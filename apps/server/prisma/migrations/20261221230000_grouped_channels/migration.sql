CREATE TABLE `channel_group` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    UNIQUE INDEX `channel_group_community_id_name_key`(`community_id`, `name`),
    UNIQUE INDEX `channel_group_id_community_id_key`(`id`, `community_id`),
    PRIMARY KEY (`id`),
    CONSTRAINT `channel_group_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `channel`
    ADD COLUMN `group_id` INTEGER NULL;

START TRANSACTION;

-- Starting over is intentional. Channel messages and their attachment links cascade.
DELETE FROM `channel`;

INSERT INTO `channel_group` (`community_id`, `name`)
SELECT `id`, '文字分组' FROM `community` ORDER BY `id`;

INSERT INTO `channel_group` (`community_id`, `name`)
SELECT `id`, '语音分组' FROM `community` ORDER BY `id`;

INSERT INTO `channel` (`community_id`, `group_id`, `name`, `kind`)
SELECT `community_id`, `id`, IF(`name` = '文字分组', '文字频道', '语音频道'),
       IF(`name` = '文字分组', 'TEXT', 'VOICE')
FROM `channel_group` ORDER BY `id`;

COMMIT;

ALTER TABLE `channel`
    MODIFY COLUMN `group_id` INTEGER NOT NULL,
    ADD INDEX `channel_group_id_community_id_idx`(`group_id`, `community_id`),
    ADD CONSTRAINT `channel_group_id_community_id_fkey` FOREIGN KEY (`group_id`, `community_id`) REFERENCES `channel_group`(`id`, `community_id`) ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `channel_kind_check` CHECK (`kind` IN ('TEXT', 'VOICE'));
