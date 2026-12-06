import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, Res,
  UploadedFile, UseGuards, UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Transform, Type } from "class-transformer";
import { IsBoolean, IsInt, IsOptional, Min } from "class-validator";
import type { Response } from "express";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FileService, MAX_UPLOAD_BYTES } from "./file.service";

class UploadDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId: number;

  @IsOptional()
  @Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)
  @IsBoolean()
  shared?: boolean;
}

class ListFilesDto extends PaginationQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  communityId: number;
}

@Controller("files")
export class FileController {
  constructor(private readonly files: FileService) {}

  @Post()
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 2 } }))
  upload(@CurrentUser() user: AuthUser, @Body() dto: UploadDto,
    @UploadedFile() upload: Parameters<FileService["upload"]>[3]) {
    return this.files.upload(user, dto.communityId, dto.shared ?? false, upload);
  }

  @Get()
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() user: AuthUser, @Query() query: ListFilesDto) {
    return this.files.list(user, query.communityId, query);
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

  @Get(":id/download")
  @UseGuards(JwtAuthGuard)
  async download(@CurrentUser() user: AuthUser, @Param("id", new ParseUUIDPipe()) id: string, @Res() res: Response) {
    const { file, path } = await this.files.downloadable(user, id);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    await new Promise<void>((resolve, reject) => res.download(path, file.name, (error) => error ? reject(error) : resolve()));
  }

  @Get(":id/content")
  async content(@Param("id", new ParseUUIDPipe()) id: string, @Query("ticket") ticket: string | undefined, @Res() res: Response) {
    const { file, path } = await this.files.publicContent(id, ticket);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-store");
    if (file.kind === "FILE") res.attachment(file.name);
    await new Promise<void>((resolve, reject) => res.sendFile(path, (error) => error ? reject(error) : resolve()));
  }
}
