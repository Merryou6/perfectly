ALTER TABLE `section`
  ADD COLUMN `description` VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE `moderation_policy`
  ADD COLUMN `low_risk` VARCHAR(16) NOT NULL DEFAULT 'PASS';
ALTER TABLE `ai_review_result`
  ADD COLUMN `model_version` VARCHAR(128) NULL;
