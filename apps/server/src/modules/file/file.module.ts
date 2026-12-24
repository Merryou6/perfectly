import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { HookModule } from "../hooks/hook.module";
import { FileController } from "./file.controller";
import { FileService } from "./file.service";
import { DriveController } from "./drive.controller";
import { DriveService } from "./drive.service";

@Module({
  imports: [AuthModule, HookModule],
  controllers: [FileController, DriveController],
  providers: [FileService, DriveService],
  exports: [FileService],
})
export class FileModule {}
