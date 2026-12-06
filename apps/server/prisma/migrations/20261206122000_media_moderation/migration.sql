-- AlterTable
ALTER TABLE `drive_file` ADD COLUMN `moderation_id` INTEGER NOT NULL AUTO_INCREMENT,
    ADD COLUMN `review_status` ENUM('PENDING', 'PUBLISHED', 'HIDDEN', 'DELETED') NOT NULL DEFAULT 'PUBLISHED',
    ADD UNIQUE INDEX `drive_file_moderation_id_key` (`moderation_id`);

INSERT INTO moderation_target
  (target_type, target_id, community_id, section_id, author_id, status, source, hit_rules, created_at, updated_at)
SELECT 'FILE', moderation_id, community_id, NULL, uploader_id, 'PASS', 'RULE', JSON_ARRAY(), created_at, created_at
FROM drive_file WHERE status = 'READY';

INSERT INTO moderation_record (moderation_id, source, result, reason, created_at)
SELECT id, source, status, '历史文件状态迁移', created_at FROM moderation_target WHERE target_type = 'FILE';
