ALTER TABLE `comment`
  ADD COLUMN `score_target_id` INTEGER NULL,
  ADD COLUMN `score_value` INTEGER NULL;

CREATE INDEX `comment_post_author_score_target_idx` ON `comment`(`post_id`, `author_id`, `score_target_id`);
