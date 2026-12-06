-- AlterTable
ALTER TABLE `community` ADD COLUMN `profile_fields` JSON NULL;

-- AlterTable
ALTER TABLE `channel_message` ADD COLUMN `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- AlterTable
ALTER TABLE `custom_field` ADD COLUMN `constraints` JSON NULL,
    ADD COLUMN `default_value` JSON NULL;

-- CreateTable
CREATE TABLE `channel_message_attachment` (
    `message_id` INTEGER NOT NULL,
    `file_id` VARCHAR(36) NOT NULL,
    `display_order` INTEGER NOT NULL,

    INDEX `channel_message_attachment_file_id_idx`(`file_id`),
    PRIMARY KEY (`message_id`, `file_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `channel_message_attachment` ADD CONSTRAINT `channel_message_attachment_message_id_fkey` FOREIGN KEY (`message_id`) REFERENCES `channel_message`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `channel_message_attachment` ADD CONSTRAINT `channel_message_attachment_file_id_fkey` FOREIGN KEY (`file_id`) REFERENCES `drive_file`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
