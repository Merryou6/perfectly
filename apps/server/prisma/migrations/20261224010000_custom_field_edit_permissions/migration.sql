ALTER TABLE `custom_field`
  ADD COLUMN `admin_editable` BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN `hook_editable` BOOLEAN NOT NULL DEFAULT false;

UPDATE `custom_field`
SET `hook_editable` = true
WHERE `member_editable` = true AND `kind` = 'NUMBER';
