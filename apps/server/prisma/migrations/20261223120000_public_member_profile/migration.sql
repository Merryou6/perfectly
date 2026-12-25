ALTER TABLE `user`
    ADD COLUMN `cover_url` VARCHAR(255) NULL,
    ADD COLUMN `bio` VARCHAR(160) NULL,
    ADD COLUMN `interests` JSON NULL,
    ADD COLUMN `website` VARCHAR(255) NULL,
    ADD COLUMN `pinned_post_id` INTEGER NULL,
    ADD CONSTRAINT `user_pinned_post_id_fkey` FOREIGN KEY (`pinned_post_id`) REFERENCES `post`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE `profile_image` (
    `id` CHAR(36) NOT NULL,
    `user_id` INTEGER NOT NULL,
    `kind` VARCHAR(8) NOT NULL,
    `mime_type` VARCHAR(32) NOT NULL,
    `content` LONGBLOB NOT NULL,
    UNIQUE INDEX `profile_image_user_kind_key`(`user_id`, `kind`),
    PRIMARY KEY (`id`),
    CONSTRAINT `profile_image_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
