import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CommunityPageController, CommunityPageVersionController, RetiredCardAssistController } from './community-page.controller';

@Module({imports:[AuthModule],controllers:[CommunityPageController, CommunityPageVersionController, RetiredCardAssistController]})
export class CommunityPageModule {}
