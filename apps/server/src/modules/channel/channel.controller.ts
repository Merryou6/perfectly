import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { ArrayMaxSize, IsArray, IsBoolean, IsUUID, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { ChannelHistoryQueryDto } from "./channel-history.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ChannelService } from "./channel.service";

class ChannelDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsOptional()
  @IsIn(["TEXT", "VOICE", "MIXED"])
  kind?: string;

  @IsOptional()
  @IsBoolean()
  memberOnly?: boolean;

  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

class MessageDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  body?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID("4", { each: true })
  fileIds?: string[];
}

class ReasonDto {
  @IsString()
  @MaxLength(255)
  reason: string;
}

@Controller("communities/:communityId")
@UseGuards(JwtAuthGuard)
export class ChannelController {
  constructor(private readonly channels: ChannelService) {}

  @Get("channels")
  list(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.channels.list(user, communityId, false);
  }

  @Get("channel-directory")
  directory(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.channels.directory(user, communityId);
  }

  @Get("manage/channels")
  all(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.channels.list(user, communityId, true);
  }

  @Post("channels")
  create(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: ChannelDto) {
    return this.channels.save(user, communityId, dto);
  }

  @Patch("channels/:id")
  update(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number, @Body() dto: ChannelDto) {
    return this.channels.save(user, communityId, dto, id);
  }

  @Post("channels/:id/ticket")
  ticket(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number) {
    return this.channels.roomTicket(user, { communityId, id });
  }

  @Get("channels/:id/messages")
  history(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number, @Query() query: ChannelHistoryQueryDto) {
    return this.channels.history(user, { communityId, id }, query);
  }

  @Post("channels/:id/messages")
  send(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number, @Body() dto: MessageDto) {
    return this.channels.send(user, { communityId, id }, dto);
  }

  @Patch("channels/:id/messages/:messageId")
  edit(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number,
    @Param("messageId", ParseIntPipe) messageId: number, @Body() dto: MessageDto) {
    return this.channels.send(user, { communityId, id }, dto, messageId);
  }

  @Get("channels/:id/files/:fileId")
  async attachment(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number,
    @Param("fileId", new ParseUUIDPipe()) fileId: string, @Res() response: Response) {
    const { file, path } = await this.channels.attachment(user, { communityId, id }, fileId);
    response.setHeader("Content-Type", file.mimeType);
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "private, no-store");
    if (file.kind === "FILE") response.attachment(file.name);
    await new Promise<void>((resolve, reject) => response.sendFile(path, (error) => error ? reject(error) : resolve()));
  }

  @Post("channels/:id/messages/:messageId/remove")
  remove(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number,
    @Param("messageId", ParseIntPipe) messageId: number, @Body() dto: ReasonDto) {
    return this.channels.remove(user, { communityId, id }, messageId, dto.reason);
  }
}
