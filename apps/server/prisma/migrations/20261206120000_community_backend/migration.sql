-- AlterTable
ALTER TABLE `user` ADD COLUMN `failed_logins` INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN `login_locked_until` DATETIME(3) NULL;

-- AlterTable
ALTER TABLE `community_member` ADD COLUMN `muted` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `posting_restricted` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `community_join_request` ADD COLUMN `review_reason` VARCHAR(255) NULL;

-- AlterTable
ALTER TABLE `post` ADD COLUMN `comments_enabled` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `rating_enabled` BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE `community_page_version` ADD COLUMN `model_name` VARCHAR(128) NULL,
    ADD COLUMN `model_provider` VARCHAR(64) NULL,
    ADD COLUMN `unsupported` JSON NULL;

-- CreateTable
CREATE TABLE `tag` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(40) NOT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `tag_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `post_tag` (
    `post_id` INTEGER NOT NULL,
    `tag_id` INTEGER NOT NULL,

    INDEX `post_tag_tag_id_post_id_idx`(`tag_id`, `post_id`),
    PRIMARY KEY (`post_id`, `tag_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `comment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `post_id` INTEGER NOT NULL,
    `author_id` INTEGER NOT NULL,
    `parent_id` INTEGER NULL,
    `body` TEXT NOT NULL,
    `status` ENUM('PENDING', 'PUBLISHED', 'HIDDEN', 'DELETED') NOT NULL DEFAULT 'PUBLISHED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `comment_post_id_status_created_at_idx`(`post_id`, `status`, `created_at`),
    INDEX `comment_parent_id_idx`(`parent_id`),
    INDEX `comment_author_id_idx`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `post_rating` (
    `post_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `score` INTEGER NOT NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `post_rating_user_id_idx`(`user_id`),
    PRIMARY KEY (`post_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `drive_file` (
    `id` VARCHAR(36) NOT NULL,
    `community_id` INTEGER NOT NULL,
    `uploader_id` INTEGER NOT NULL,
    `name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(100) NOT NULL,
    `kind` ENUM('IMAGE', 'VIDEO', 'AUDIO', 'FILE') NOT NULL,
    `size` INTEGER NOT NULL,
    `status` ENUM('PROCESSING', 'READY', 'FAILED', 'DELETED') NOT NULL,
    `shared` BOOLEAN NOT NULL DEFAULT false,
    `duration` DOUBLE NULL,
    `error` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `drive_file_community_id_shared_status_created_at_idx`(`community_id`, `shared`, `status`, `created_at`),
    INDEX `drive_file_uploader_id_idx`(`uploader_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `post_attachment` (
    `post_id` INTEGER NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `display_order` INTEGER NOT NULL,

    INDEX `post_attachment_file_id_idx`(`file_id`),
    PRIMARY KEY (`post_id`, `file_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `comment_attachment` (
    `comment_id` INTEGER NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `display_order` INTEGER NOT NULL,

    INDEX `comment_attachment_file_id_idx`(`file_id`),
    PRIMARY KEY (`comment_id`, `file_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `moderation_target` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `target_type` ENUM('POST', 'COMMENT', 'COMMENT_ATTACHMENT', 'CHANNEL_MESSAGE', 'FILE', 'USER') NOT NULL,
    `target_id` INTEGER NOT NULL,
    `community_id` INTEGER NOT NULL,
    `section_id` INTEGER NOT NULL,
    `author_id` INTEGER NOT NULL,
    `status` ENUM('PENDING', 'PASS', 'HIDE', 'DELETE') NOT NULL,
    `source` ENUM('MANUAL', 'RULE', 'AI') NOT NULL,
    `latest_ai_id` INTEGER NULL,
    `hit_rules` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `moderation_target_community_id_status_created_at_idx`(`community_id`, `status`, `created_at`),
    INDEX `moderation_target_author_id_idx`(`author_id`),
    UNIQUE INDEX `moderation_target_target_type_target_id_key`(`target_type`, `target_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `moderation_record` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `moderation_id` INTEGER NOT NULL,
    `source` ENUM('MANUAL', 'RULE', 'AI') NOT NULL,
    `result` ENUM('PENDING', 'PASS', 'HIDE', 'DELETE') NOT NULL,
    `reason` VARCHAR(255) NOT NULL,
    `reviewer_id` INTEGER NULL,
    `reviewed_at` DATETIME(3) NULL,
    `ai_review_result_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `moderation_record_moderation_id_id_idx`(`moderation_id`, `id`),
    INDEX `moderation_record_ai_review_result_id_idx`(`ai_review_result_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ai_review_result` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `moderation_id` INTEGER NOT NULL,
    `target_type` ENUM('POST', 'COMMENT', 'COMMENT_ATTACHMENT', 'CHANNEL_MESSAGE', 'FILE', 'USER') NOT NULL,
    `target_id` INTEGER NOT NULL,
    `risk_level` ENUM('HIGH', 'MEDIUM', 'LOW') NOT NULL,
    `labels` JSON NOT NULL,
    `recommendation` VARCHAR(40) NOT NULL,
    `rationale` VARCHAR(1000) NOT NULL,
    `provider` VARCHAR(64) NOT NULL,
    `model_name` VARCHAR(128) NOT NULL,
    `latency_ms` INTEGER NOT NULL,
    `status` ENUM('SUCCESS', 'TIMEOUT', 'ERROR', 'INVALID_OUTPUT', 'FALLBACK') NOT NULL,
    `failure_reason` VARCHAR(255) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `ai_review_result_moderation_id_id_idx`(`moderation_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `moderation_policy` (
    `community_id` INTEGER NOT NULL,
    `ai_enabled` BOOLEAN NOT NULL DEFAULT true,
    `medium_risk` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `on_failure` VARCHAR(16) NOT NULL DEFAULT 'PASS',

    PRIMARY KEY (`community_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `sensitive_word` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `word` VARCHAR(100) NOT NULL,
    `action` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `sensitive_word_community_id_word_key`(`community_id`, `word`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_log` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `actor_id` INTEGER NOT NULL,
    `community_id` INTEGER NULL,
    `action` VARCHAR(50) NOT NULL,
    `target_id` INTEGER NULL,
    `details` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_log_community_id_created_at_idx`(`community_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `notification` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `user_id` INTEGER NOT NULL,
    `kind` VARCHAR(40) NOT NULL,
    `message` VARCHAR(255) NOT NULL,
    `data` JSON NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_user_id_read_at_id_idx`(`user_id`, `read_at`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `post_tag` ADD CONSTRAINT `post_tag_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `post_tag` ADD CONSTRAINT `post_tag_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `tag`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment` ADD CONSTRAINT `comment_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment` ADD CONSTRAINT `comment_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment` ADD CONSTRAINT `comment_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `comment`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `post_rating` ADD CONSTRAINT `post_rating_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `post_rating` ADD CONSTRAINT `post_rating_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `drive_file` ADD CONSTRAINT `drive_file_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `drive_file` ADD CONSTRAINT `drive_file_uploader_id_fkey` FOREIGN KEY (`uploader_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `post_attachment` ADD CONSTRAINT `post_attachment_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `post_attachment` ADD CONSTRAINT `post_attachment_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `drive_file`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment_attachment` ADD CONSTRAINT `comment_attachment_comment_id_fkey` FOREIGN KEY (`comment_id`) REFERENCES `comment`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `comment_attachment` ADD CONSTRAINT `comment_attachment_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `drive_file`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `moderation_target` ADD CONSTRAINT `moderation_target_latest_ai_id_fkey` FOREIGN KEY (`latest_ai_id`) REFERENCES `ai_review_result`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `moderation_record` ADD CONSTRAINT `moderation_record_ai_review_result_id_fkey` FOREIGN KEY (`ai_review_result_id`) REFERENCES `ai_review_result`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `moderation_record` ADD CONSTRAINT `moderation_record_moderation_id_fkey` FOREIGN KEY (`moderation_id`) REFERENCES `moderation_target`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ai_review_result` ADD CONSTRAINT `ai_review_result_moderation_id_fkey` FOREIGN KEY (`moderation_id`) REFERENCES `moderation_target`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `moderation_policy` ADD CONSTRAINT `moderation_policy_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `notification` ADD CONSTRAINT `notification_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- Preserve the existing content as manageable records on upgrade.
INSERT INTO moderation_target
  (target_type, target_id, community_id, section_id, author_id, status, source, hit_rules, created_at, updated_at)
SELECT 'POST', id, community_id, section_id, author_id,
  CASE status WHEN 'PUBLISHED' THEN 'PASS' WHEN 'HIDDEN' THEN 'HIDE' WHEN 'DELETED' THEN 'DELETE' ELSE 'PENDING' END,
  'RULE', JSON_ARRAY(), created_at, updated_at
FROM post;

INSERT INTO moderation_record (moderation_id, source, result, reason, created_at)
SELECT id, source, status, '历史内容状态迁移', created_at FROM moderation_target;
