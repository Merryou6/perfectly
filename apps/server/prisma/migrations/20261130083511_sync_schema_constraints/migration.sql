-- DropForeignKey
ALTER TABLE `post` DROP FOREIGN KEY `posts_author_id_fkey`;

-- DropIndex
DROP INDEX `posts_status_created_at_idx` ON `post`;

-- CreateIndex
CREATE INDEX `community_page_current_version_id_idx` ON `community_page`(`current_version_id`);

-- AddForeignKey
ALTER TABLE `post` ADD CONSTRAINT `post_author_id_fkey` FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER TABLE `post` RENAME INDEX `posts_author_id_created_at_idx` TO `post_author_id_created_at_idx`;

-- RenameIndex
ALTER TABLE `user` RENAME INDEX `users_status_idx` TO `user_status_idx`;

-- RenameIndex
ALTER TABLE `user` RENAME INDEX `users_username_key` TO `user_username_key`;
