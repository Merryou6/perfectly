import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { SocialController, SocialService } from "./social.controller";

@Module({ imports: [AuthModule], controllers: [SocialController], providers: [SocialService] })
export class SocialModule {}
