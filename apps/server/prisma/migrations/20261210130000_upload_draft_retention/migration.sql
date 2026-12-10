ALTER TABLE `drive_file` ADD COLUMN `draft_expires_at` DATETIME(3) NULL;
CREATE INDEX `drive_file_status_draft_expires_at_idx` ON `drive_file`(`status`, `draft_expires_at`);
CREATE INDEX `drive_file_copied_from_id_idx` ON `drive_file`(`copied_from_id`);
