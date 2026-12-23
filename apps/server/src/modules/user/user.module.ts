import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { UserController } from "./user.controller";
import { UserService } from "./user.service";
import { MemberProfileService } from "./member-profile.service";

@Module({
  imports: [AuthModule],
  controllers: [UserController],
  providers: [UserService, MemberProfileService],
})
export class UserModule {}
