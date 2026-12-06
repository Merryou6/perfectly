import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { PostsController } from "./posts.controller";
import { PostsService } from "./posts.service";

import { FileModule } from "../file/file.module";
import { ModerationModule } from "../moderation/moderation.module";

import { TagsController } from "./tags.controller";

@Module({
  imports: [AuthModule, FileModule, ModerationModule],
  controllers: [PostsController, TagsController],
  providers: [PostsService],
})
export class PostsModule {}
