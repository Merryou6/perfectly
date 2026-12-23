CREATE TABLE `cloud_moderation_policy` (
    `community_id` INTEGER NOT NULL,
    `ai_enabled` BOOLEAN NOT NULL DEFAULT true,
    `low_risk` VARCHAR(16) NOT NULL DEFAULT 'PASS',
    `medium_risk` VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    `on_failure` VARCHAR(16) NOT NULL DEFAULT 'PASS',

    PRIMARY KEY (`community_id`),
    CONSTRAINT `cloud_moderation_policy_community_id_fkey`
        FOREIGN KEY (`community_id`) REFERENCES `community`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO `cloud_moderation_policy` (`community_id`, `ai_enabled`, `low_risk`, `medium_risk`, `on_failure`)
SELECT `community_id`, `ai_enabled`, `low_risk`, `medium_risk`, `on_failure` FROM `moderation_policy`;
