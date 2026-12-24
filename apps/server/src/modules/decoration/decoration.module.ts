import { ThemeController } from './theme.controller';
import { DecorationGenerator } from './decoration-generator.service';
import { DecorationReader } from './decoration-reader.service';
import { PostsModule } from '../posts/posts.module';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AiModule } from '../ai/ai.module';
import { CustomizationModule } from '../customization/customization.module';
import { DecorationService } from './decoration.service';
import { DecorationController } from './decoration.controller';

@Module({imports:[PostsModule,AuthModule,AiModule,CustomizationModule],controllers:[DecorationController,ThemeController],providers:[DecorationGenerator,DecorationService,DecorationReader],exports:[DecorationService]})
export class DecorationModule {}
