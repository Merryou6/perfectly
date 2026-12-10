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
  list(@Query() query: ListFilesDto) {
    return this.files.list(query.communityId, query);
  }

  @Get("reusable-doodles")
  reusableDoodles(@Query() query: ListFilesDto) {
    return this.files.reusableDoodles(query.communityId, query);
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
