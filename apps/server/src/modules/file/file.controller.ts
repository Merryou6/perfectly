import {
  Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Res,
  Headers, UseGuards,
} from "@nestjs/common";
import { Type } from "class-transformer";
import { IsInt, Min } from "class-validator";
import type { Response } from "express";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FileService } from "./file.service";
import { sendStoredFile } from "./send-stored-file";

class ListFilesDto extends PaginationQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId: number;
}

@Controller("files")
export class FileController {
  constructor(private readonly files: FileService, private readonly auth: JwtAuthGuard) {}

  @Get()
  async list(@Query() query: ListFilesDto, @Headers("authorization") authorization?: string) {
    return this.files.list(query.communityId, query, await this.auth.optional(authorization));
  }

  @Get("manage")
  @UseGuards(JwtAuthGuard)
  manageList(@Query() query: ListFilesDto, @CurrentUser() user: AuthUser) {
    return this.files.list(query.communityId, query, user, true);
  }

  @Get("reusable-doodles")
  async reusableDoodles(@Query() query: ListFilesDto, @Headers("authorization") authorization?: string) {
    return this.files.reusableDoodles(query.communityId, query, await this.auth.optional(authorization));
  }

  @Get(":id/access")
  @UseGuards(JwtAuthGuard)
  contentAccess(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string, @Query("manage") manage?: string) {
    return this.files.contentAccess(user, id, manage === "1");
  }

  @Get(":id")
  @UseGuards(JwtAuthGuard)
  inspect(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.files.inspect(user, id);
  }

  @Delete(":id")
  @UseGuards(JwtAuthGuard)
  remove(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.files.remove(user, id);
  }

  @Post(":id/copy-doodle")
  @UseGuards(JwtAuthGuard)
  copyDoodle(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string) {
    return this.files.duplicateDoodle(user, id);
  }

  @Get(":id/download")
  async download(@Headers("authorization") authorization: string | undefined, @Param("id", new ParseUUIDPipe()) id: string, @Res() res: Response) {
    const user = authorization?.startsWith("Bearer ") ? await this.auth.authenticate(authorization.slice(7)) : undefined;
    const { file, path } = await this.files.downloadable(user, id);
    await this.files.assertExplicitDownload(user, file);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    await sendStoredFile(res, path, file.name);
  }

  @Get(":id/content")
  async content(@Param("id", new ParseUUIDPipe()) id: string, @Query("ticket") ticket: string | undefined,
    @Query("download") download: string | undefined, @Headers("authorization") authorization: string | undefined, @Res() res: Response) {
    const { file, path, user } = await this.files.publicContent(id, ticket, await this.auth.optional(authorization), download === "1");
    if (file.kind === "FILE" || download === "1") await this.files.assertExplicitDownload(user, file);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    if (file.kind === "FILE" || download === "1") res.attachment(file.name);
    await sendStoredFile(res, path);
  }
}
