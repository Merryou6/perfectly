import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { FileModule } from "../file/file.module";
import { ModerationModule } from "../moderation/moderation.module";
import { MediaIntakeController } from "./media-intake.controller";

@Module({ imports: [AuthModule, FileModule, ModerationModule], controllers: [MediaIntakeController] })
export class MediaIntakeModule {}
