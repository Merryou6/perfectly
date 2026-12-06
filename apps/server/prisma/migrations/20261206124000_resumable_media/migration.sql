-- AlterTable
ALTER TABLE `drive_file` ADD COLUMN `lease_expires_at` DATETIME(3) NULL,
    ADD COLUMN `processing_lease` VARCHAR(36) NULL,
    ADD COLUMN `review_type` ENUM('POST', 'COMMENT', 'COMMENT_ATTACHMENT', 'CHANNEL_MESSAGE', 'FILE', 'USER') NULL,
    ADD COLUMN `storage_key` VARCHAR(80) NULL;

-- CreateIndex
CREATE INDEX `drive_file_status_lease_expires_at_created_at_idx` ON `drive_file`(`status`, `lease_expires_at`, `created_at`);
