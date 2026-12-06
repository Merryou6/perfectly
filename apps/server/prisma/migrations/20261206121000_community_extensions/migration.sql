-- AlterTable
ALTER TABLE `community` ADD COLUMN `theme` JSON NULL;

-- AlterTable
ALTER TABLE `drive_file` ADD COLUMN `copied_from_id` VARCHAR(36) NULL,
    ADD COLUMN `doodle` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `reusable` BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE `moderation_target` MODIFY `section_id` INTEGER NULL;

-- CreateTable
CREATE TABLE `special_post` (
    `post_id` INTEGER NOT NULL,
    `config` JSON NOT NULL,
    `starts_at` DATETIME(3) NULL,
    `ends_at` DATETIME(3) NULL,
    `closed_at` DATETIME(3) NULL,
    `cancelled` BOOLEAN NOT NULL DEFAULT false,
    `result` JSON NULL,

    PRIMARY KEY (`post_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `special_participation` (
    `post_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `value` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `special_participation_user_id_idx`(`user_id`),
    PRIMARY KEY (`post_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `friendship` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `requester_id` INTEGER NOT NULL,
    `recipient_id` INTEGER NOT NULL,
    `lower_user_id` INTEGER NOT NULL,
    `upper_user_id` INTEGER NOT NULL,
    `status` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `friendship_requester_id_idx`(`requester_id`),
    INDEX `friendship_recipient_id_idx`(`recipient_id`),
    UNIQUE INDEX `friendship_lower_user_id_upper_user_id_key`(`lower_user_id`, `upper_user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `channel` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `description` VARCHAR(255) NOT NULL DEFAULT '',
    `kind` VARCHAR(16) NOT NULL DEFAULT 'TEXT',
    `member_only` BOOLEAN NOT NULL DEFAULT true,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `channel_community_id_name_key`(`community_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `channel_message` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `channel_id` INTEGER NOT NULL,
    `author_id` INTEGER NOT NULL,
    `body` TEXT NOT NULL,
    `status` ENUM('PENDING', 'PUBLISHED', 'HIDDEN', 'DELETED') NOT NULL DEFAULT 'PUBLISHED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `channel_message_channel_id_status_id_idx`(`channel_id`, `status`, `id`),
    INDEX `channel_message_author_id_idx`(`author_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `key` VARCHAR(40) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `kind` VARCHAR(16) NOT NULL,
    `public` BOOLEAN NOT NULL DEFAULT false,
    `member_editable` BOOLEAN NOT NULL DEFAULT false,
    `active` BOOLEAN NOT NULL DEFAULT true,

    UNIQUE INDEX `custom_field_community_id_key_key`(`community_id`, `key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `custom_field_value` (
    `field_id` INTEGER NOT NULL,
    `user_id` INTEGER NOT NULL,
    `value` JSON NOT NULL,
    `numeric_value` DOUBLE NULL,
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `custom_field_value_field_id_numeric_value_user_id_idx`(`field_id`, `numeric_value`, `user_id`),
    INDEX `custom_field_value_user_id_idx`(`user_id`),
    PRIMARY KEY (`field_id`, `user_id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `leaderboard` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `field_id` INTEGER NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `description` VARCHAR(255) NOT NULL DEFAULT '',
    `direction` VARCHAR(4) NOT NULL DEFAULT 'DESC',
    `limit` INTEGER NOT NULL DEFAULT 10,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `public` BOOLEAN NOT NULL DEFAULT true,

    INDEX `leaderboard_community_id_active_idx`(`community_id`, `active`),
    INDEX `leaderboard_field_id_idx`(`field_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_hook` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `event` VARCHAR(40) NOT NULL,
    `program` JSON NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT false,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `event_hook_community_id_event_enabled_idx`(`community_id`, `event`, `enabled`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `event_hook_run` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `hook_id` INTEGER NOT NULL,
    `hook_name` VARCHAR(40) NOT NULL,
    `test` BOOLEAN NOT NULL DEFAULT false,
    `success` BOOLEAN NOT NULL,
    `info` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `event_hook_run_hook_id_id_idx`(`hook_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_announcement` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `text` VARCHAR(255) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `community_announcement_community_id_id_idx`(`community_id`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `special_post` ADD CONSTRAINT `special_post_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `post`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `special_participation` ADD CONSTRAINT `special_participation_post_id_fkey` FOREIGN KEY (`post_id`) REFERENCES `special_post`(`post_id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `special_participation` ADD CONSTRAINT `special_participation_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `friendship` ADD CONSTRAINT `friendship_requester_id_fkey` FOREIGN KEY (`requester_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `friendship` ADD CONSTRAINT `friendship_recipient_id_fkey` FOREIGN KEY (`recipient_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `channel` ADD CONSTRAINT `channel_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `channel_message` ADD CONSTRAINT `channel_message_channel_id_fkey` FOREIGN KEY (`channel_id`) REFERENCES `channel`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `channel_message` ADD CONSTRAINT `channel_message_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field` ADD CONSTRAINT `custom_field_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_value` ADD CONSTRAINT `custom_field_value_field_id_fkey` FOREIGN KEY (`field_id`) REFERENCES `custom_field`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `custom_field_value` ADD CONSTRAINT `custom_field_value_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leaderboard` ADD CONSTRAINT `leaderboard_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `leaderboard` ADD CONSTRAINT `leaderboard_field_id_fkey` FOREIGN KEY (`field_id`) REFERENCES `custom_field`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `event_hook` ADD CONSTRAINT `event_hook_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `event_hook_run` ADD CONSTRAINT `event_hook_run_hook_id_fkey` FOREIGN KEY (`hook_id`) REFERENCES `event_hook`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_announcement` ADD CONSTRAINT `community_announcement_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
