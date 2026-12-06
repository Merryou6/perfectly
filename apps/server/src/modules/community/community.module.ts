import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { CommunityController } from "./community.controller";
import { CommunityService } from "./community.service";

import { CommunityManagementController } from "./community-management.controller";
import { CommunityManagementService } from "./community-management.service";

@Module({
  imports: [AuthModule],
  controllers: [CommunityController, CommunityManagementController],
  providers: [CommunityService, CommunityManagementService],
})
export class CommunityModule {}
