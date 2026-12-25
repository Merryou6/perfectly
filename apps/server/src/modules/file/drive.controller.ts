import { Body, Controller, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ChangeDriveEntryDto, CreateDriveFolderDto, DriveListDto, DrivePolicyDto, FolderQueryDto, RemoveDriveFolderDto } from "./drive.dto";
import { DriveService } from "./drive.service";

@Controller("communities/:communityId/drive")
@UseGuards(JwtAuthGuard)
export class DriveController {
  constructor(private readonly drive: DriveService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number, @Query() query: DriveListDto) {
    return this.drive.list(user, id, query);
  }

  @Get("folders")
  folders(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number, @Query() query: FolderQueryDto) {
    return this.drive.folders(user, id, query.parentId);
  }

  @Post("folders")
  createFolder(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Body() dto: CreateDriveFolderDto) {
    return this.drive.createFolder(user, id, dto);
  }

  @Get("folders/:folderId/policy")
  policy(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Param("folderId", ParseUUIDPipe) folderId: string) {
    return this.drive.policy(user, id, folderId);
  }

  @Put("folders/:folderId/policy")
  setPolicy(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Param("folderId", ParseUUIDPipe) folderId: string, @Body() dto: DrivePolicyDto) {
    return this.drive.setPolicy(user, id, folderId, dto);
  }

  @Patch("entries/:entryId")
  changeEntry(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Param("entryId", ParseUUIDPipe) entryId: string, @Body() dto: ChangeDriveEntryDto) {
    return this.drive.changeEntry(user, id, entryId, dto);
  }

  @Get("folders/:folderId/deletion-preview")
  deletionPreview(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Param("folderId", ParseUUIDPipe) folderId: string) {
    return this.drive.deletionPreview(user, id, folderId);
  }

  @Delete("folders/:folderId")
  removeFolder(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) id: number,
    @Param("folderId", ParseUUIDPipe) folderId: string, @Body() dto: RemoveDriveFolderDto) {
    return this.drive.removeFolder(user, id, folderId, dto.revision);
  }
}
