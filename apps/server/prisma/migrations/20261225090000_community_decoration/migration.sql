-- CreateTable
CREATE TABLE `community_decoration` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `community_id` INTEGER NOT NULL,
    `revision` INTEGER NOT NULL DEFAULT 0,
    `draft` JSON NULL,
    `draft_source_id` INTEGER NULL,
    `draft_model` VARCHAR(128) NULL,
    `base_version_id` INTEGER NULL,
    `current_version_id` INTEGER NULL,
    `updated_by_id` INTEGER NULL,
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `community_decoration_community_id_key`(`community_id`),
    UNIQUE INDEX `community_decoration_current_version_id_key`(`current_version_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `community_decoration_version` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `decoration_id` INTEGER NOT NULL,
    `version_no` INTEGER NOT NULL,
    `revision` INTEGER NOT NULL,
    `document` JSON NOT NULL,
    `source_version_id` INTEGER NULL,
    `created_by_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `change_summary` VARCHAR(255) NOT NULL,
    `changes` JSON NOT NULL,
    `operation_id` VARCHAR(80) NOT NULL,
    `request_hash` CHAR(64) NOT NULL,
    `model` VARCHAR(128) NULL,

    UNIQUE INDEX `community_decoration_version_decoration_id_version_no_key`(`decoration_id`, `version_no`),
    UNIQUE INDEX `decoration_operation`(`decoration_id`, `created_by_id`, `operation_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `community_decoration` ADD CONSTRAINT `community_decoration_community_id_fkey` FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_decoration` ADD CONSTRAINT `community_decoration_current_version_id_fkey` FOREIGN KEY (`current_version_id`) REFERENCES `community_decoration_version`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `community_decoration_version` ADD CONSTRAINT `community_decoration_version_decoration_id_fkey` FOREIGN KEY (`decoration_id`) REFERENCES `community_decoration`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
