ALTER TABLE `auth_session`
  ADD COLUMN `refresh_hash` CHAR(64) NULL,
  ADD COLUMN `persistent` BOOLEAN NOT NULL DEFAULT false;
