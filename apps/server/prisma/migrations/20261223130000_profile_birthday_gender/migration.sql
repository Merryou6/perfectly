ALTER TABLE `user`
    ADD COLUMN `birth_date` DATE NULL,
    ADD COLUMN `gender` ENUM('FEMALE', 'MALE', 'OTHER') NULL;
