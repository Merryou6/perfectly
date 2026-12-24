import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AiModule } from '../ai/ai.module';
import { CustomizationModule } from '../customization/customization.module';
import { DecorationService } from './decoration.service';
import { DecorationController } from './decoration.controller';

@Module({imports:[AuthModule,AiModule,CustomizationModule],controllers:[DecorationController],providers:[DecorationService],exports:[DecorationService]})
export class DecorationModule {}
