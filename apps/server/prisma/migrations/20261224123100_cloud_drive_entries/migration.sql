ALTER TABLE drive_file
  ADD COLUMN first_published_at DATETIME(3) NULL,
  ADD COLUMN drive_category ENUM('IMAGE','VIDEO','AUDIO','DOCUMENT','ARCHIVE','OTHER') NULL;

CREATE TABLE drive_entry (
  id VARCHAR(36) NOT NULL,
  community_id INT NOT NULL,
  parent_id VARCHAR(36) NULL,
  file_id VARCHAR(36) NULL,
  owner_id INT NULL,
  is_root BOOLEAN NULL,
  name VARCHAR(255) NOT NULL,
  name_key VARCHAR(255) NULL,
  folder_mode ENUM('ADMIN_ONLY','SELECTED_USERS','ALL_MEMBERS') NOT NULL DEFAULT 'ADMIN_ONLY',
  allowed_users JSON NULL,
  removed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE INDEX drive_entry_community_id_is_root_key (community_id, is_root),
  UNIQUE INDEX drive_entry_parent_id_name_key_key (parent_id, name_key),
  UNIQUE INDEX drive_entry_file_id_key (file_id),
  INDEX drive_entry_community_id_removed_at_idx (community_id, removed_at),
  INDEX drive_entry_owner_id_idx (owner_id),
  CONSTRAINT drive_entry_community_id_fkey FOREIGN KEY (community_id) REFERENCES community(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT drive_entry_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES drive_entry(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT drive_entry_file_id_fkey FOREIGN KEY (file_id) REFERENCES drive_file(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT drive_entry_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES user(id) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO drive_entry (id, community_id, is_root, name, created_at, updated_at)
SELECT UUID(), id, TRUE, '全部文件', created_at, created_at FROM community;

UPDATE drive_file AS file
LEFT JOIN (
  SELECT target.target_id, MIN(record.created_at) AS published_at
  FROM moderation_target AS target
  JOIN moderation_record AS record ON record.moderation_id = target.id AND record.result = 'PASS'
  WHERE target.target_type IN ('FILE','COMMENT_ATTACHMENT')
  GROUP BY target.target_id
) AS history ON history.target_id = file.moderation_id
SET file.first_published_at = COALESCE(history.published_at,
      CASE WHEN file.status = 'READY' AND file.review_status = 'PUBLISHED' THEN file.created_at ELSE NULL END),
    file.drive_category = CASE
      WHEN file.kind <> 'FILE' THEN file.kind
      WHEN LOWER(file.name) REGEXP '[.](docx?|xlsx?|pptx?|pdf|md|txt|rtf|odt|ods|csv)$' THEN 'DOCUMENT'
      WHEN LOWER(file.name) REGEXP '[.](zip|rar|7z|tar|gz|bz2|xz)$' THEN 'ARCHIVE'
      ELSE 'OTHER' END
WHERE file.shared = TRUE;

-- Allocate duplicate names in upload order. Reserve the first occurrence of
-- every original name before assigning suffixes (including original (n) names).
INSERT INTO drive_entry (id, community_id, parent_id, file_id, owner_id, name, name_key, created_at, updated_at)
WITH active_files AS (
  SELECT id, community_id, uploader_id, created_at, TRIM(name) AS name,
    ROW_NUMBER() OVER (PARTITION BY community_id, TRIM(name) ORDER BY created_at, id) AS occurrence,
    COUNT(*) OVER (PARTITION BY community_id, TRIM(name)) AS group_size,
    ROW_NUMBER() OVER (PARTITION BY community_id ORDER BY id) AS number_in_community
  FROM drive_file
  WHERE shared = TRUE AND status IN ('READY','PROCESSING') AND review_status IN ('PENDING','PUBLISHED')
), reserved_names AS (
  SELECT * FROM active_files WHERE occurrence = 1
), candidate_suffixes AS (
  SELECT base.community_id, base.name AS original_name, numbers.number_in_community AS suffix,
    CASE WHEN LOCATE('.', REVERSE(base.name)) BETWEEN 2 AND CHAR_LENGTH(base.name) - 1
      THEN CONCAT(
        LEFT(base.name, LEAST(CHAR_LENGTH(base.name) - LOCATE('.', REVERSE(base.name)),
          GREATEST(0, 252 - CHAR_LENGTH(numbers.number_in_community) - LOCATE('.', REVERSE(base.name))))),
        ' (', numbers.number_in_community, ')', RIGHT(base.name, LOCATE('.', REVERSE(base.name))))
      ELSE CONCAT(LEFT(base.name, 252 - CHAR_LENGTH(numbers.number_in_community)), ' (', numbers.number_in_community, ')') END AS new_name
  FROM reserved_names AS base
  JOIN active_files AS numbers ON numbers.community_id = base.community_id
  WHERE base.group_size > 1
), available_names AS (
  SELECT candidates.*,
    ROW_NUMBER() OVER (PARTITION BY candidates.community_id, candidates.original_name ORDER BY candidates.suffix) AS position_in_group
  FROM candidate_suffixes AS candidates
  LEFT JOIN reserved_names AS used ON used.community_id = candidates.community_id AND used.name = candidates.new_name
  WHERE used.id IS NULL
), resolved_names AS (
  SELECT file.*, IF(file.occurrence = 1, file.name, candidate.new_name) AS final_name
  FROM active_files AS file
  LEFT JOIN available_names AS candidate ON candidate.community_id = file.community_id
    AND candidate.original_name = file.name AND candidate.position_in_group = file.occurrence - 1
)
SELECT UUID(), file.community_id, root.id, file.id, file.uploader_id, file.final_name, file.final_name, file.created_at, file.created_at
FROM resolved_names AS file
JOIN drive_entry AS root ON root.community_id = file.community_id AND root.is_root = TRUE;

INSERT INTO drive_entry (id, community_id, parent_id, file_id, owner_id, name, created_at, updated_at)
SELECT UUID(), file.community_id, root.id, file.id, file.uploader_id, file.name, file.created_at, file.created_at
FROM drive_file AS file JOIN drive_entry AS root ON root.community_id = file.community_id AND root.is_root = TRUE
WHERE file.shared = TRUE AND file.status = 'READY' AND file.review_status = 'HIDDEN';

INSERT INTO audit_log (actor_id, community_id, action, details)
SELECT 0, file.community_id, 'MIGRATE_DRIVE_NAME', JSON_OBJECT('fileId', file.id, 'oldName', file.name, 'newName', entry.name)
FROM drive_file AS file JOIN drive_entry AS entry ON entry.file_id = file.id
WHERE BINARY file.name <> BINARY entry.name;

UPDATE drive_file AS file JOIN drive_entry AS entry ON entry.file_id = file.id
SET file.name = entry.name WHERE BINARY file.name <> BINARY entry.name;
