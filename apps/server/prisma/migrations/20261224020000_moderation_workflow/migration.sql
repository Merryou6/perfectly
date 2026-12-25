ALTER TABLE `moderation_policy` ADD COLUMN `mode` ENUM('MODEL', 'PASS', 'MANUAL') NOT NULL DEFAULT 'MODEL', ADD COLUMN `model_rules` JSON NULL;
ALTER TABLE `cloud_moderation_policy` ADD COLUMN `mode` ENUM('MODEL', 'PASS', 'MANUAL') NOT NULL DEFAULT 'MODEL', ADD COLUMN `model_rules` JSON NULL;
ALTER TABLE `ai_review_result` ADD COLUMN `matched_rules` JSON NULL;

UPDATE `moderation_policy` SET `mode` = 'PASS' WHERE `ai_enabled` = false;
UPDATE `cloud_moderation_policy` SET `mode` = 'PASS' WHERE `ai_enabled` = false;
