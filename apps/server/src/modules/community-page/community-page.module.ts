import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CommunityPageController, CommunityPageVersionController } from './community-page.controller';

@Module({imports:[AuthModule],controllers:[CommunityPageController, CommunityPageVersionController]})
export class CommunityPageModule {}
