import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { CustomizationModule } from "../customization/customization.module";
import { CardResourcesService } from "./card-resources.service";
import { AuthModule } from "../auth/auth.module";
import { CommunityPageController, CommunityPageVersionController } from "./community-page.controller";
import { CommunityPageService } from "./community-page.service";

@Module({
  imports: [AuthModule, AiModule, CustomizationModule],
  controllers: [CommunityPageController, CommunityPageVersionController],
  providers: [CommunityPageService, CardResourcesService],
})
export class CommunityPageModule {}
