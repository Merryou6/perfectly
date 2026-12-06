import { Module } from "@nestjs/common";
import { HookModule } from "../hooks/hook.module";
import { AuthModule } from "../auth/auth.module";
import { FileModule } from "../file/file.module";
import { ModerationModule } from "../moderation/moderation.module";
import { InteractionController } from "./interaction.controller";
import { InteractionService } from "./interaction.service";
import { SpecialService } from "./special.service";

@Module({
  imports: [AuthModule, FileModule, ModerationModule, HookModule],
  controllers: [InteractionController],
  providers: [InteractionService, SpecialService],
})
export class InteractionModule {}
