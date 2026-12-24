import { HookModule } from "../hooks/hook.module";
import { Module } from "@nestjs/common";
import { FileModule } from "../file/file.module";
import { AuthModule } from "../auth/auth.module";
import { ModerationModule } from "../moderation/moderation.module";
import { ChannelController } from "./channel.controller";
import { ChannelService } from "./channel.service";
import { RealtimeGateway } from "./realtime.gateway";

@Module({
  imports: [HookModule, AuthModule, ModerationModule, FileModule], controllers: [ChannelController],
  providers: [ChannelService, RealtimeGateway], exports: [RealtimeGateway],
})
export class ChannelModule {}
