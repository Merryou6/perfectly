import { PresenceService } from "./presence.service";
import { Module } from "@nestjs/common";
import { AiModule } from "../ai/ai.module";
import { AuthModule } from "../auth/auth.module";
import { HookController } from "./hook.controller";
import { HookService } from "./hook.service";

@Module({ imports: [AiModule, AuthModule], controllers: [HookController], providers: [HookService, PresenceService], exports: [HookService, PresenceService] })
export class HookModule {}
