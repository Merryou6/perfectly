import { PresenceService } from "./presence.service";
import { RequireCommunityContent } from "../../common/permissions/community-content.guard";
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from "class-validator";
import type { PublishCommunityAnnouncementInput } from "@perfectly/contracts";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { hookEvents, type HookEvent } from "./hook-program";
import { HookService } from "./hook.service";

class HookDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  name?: string;

  @IsOptional()
  @IsIn(hookEvents)
  event?: HookEvent;

  @IsOptional()
  @IsString()
  @MaxLength(16384)
  script?: string;

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

class GenerateDto {
  @IsIn(hookEvents)
  event: HookEvent;

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  prompt: string;
}

class PublishAnnouncementDto implements PublishCommunityAnnouncementInput {
  @IsString()
  @MaxLength(255, { message: "公告不能超过 255 个字符" })
  @Matches(/\S/u, { message: "请填写公告内容" })
  text: string;

  @Matches(/^[a-f\d]{32}$/u, { message: "公告请求编号无效" })
  clientRequestId: string;
}

@Controller()
export class HookController {
  constructor(private readonly hooks: HookService, private readonly presence: PresenceService) {}

  @Post("communities/:id/presence-ticket")
  @UseGuards(JwtAuthGuard)
  ticket(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.presence.ticket(user, id);
  }

  @Get("hooks/events")
  @UseGuards(JwtAuthGuard)
  events() {
    return this.hooks.events();
  }

  @Get("communities/:id/announcements")
  @RequireCommunityContent("id")
  announcements(@Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.hooks.announcements(id, query);
  }

  @Post("communities/:id/announcements")
  @UseGuards(JwtAuthGuard)
  publishAnnouncement(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: PublishAnnouncementDto) {
    return this.hooks.publishAnnouncement(user, id, dto);
  }

  @Get("communities/:id/hooks")
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.hooks.list(user, id);
  }

  @Post("communities/:id/hooks")
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: HookDto) {
    return this.hooks.save(user, dto, { communityId: id });
  }

  @Post("communities/:id/hooks/generate")
  @UseGuards(JwtAuthGuard)
  generate(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: GenerateDto) {
    return this.hooks.generate(user, id, dto.event, dto.prompt);
  }

  @Patch("hooks/:id")
  @UseGuards(JwtAuthGuard)
  update(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: HookDto) {
    return this.hooks.save(user, dto, { id });
  }

  @Delete("hooks/:id")
  @UseGuards(JwtAuthGuard)
  delete(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number,
    @Query("version", ParseIntPipe) version: number) {
    return this.hooks.remove(user, id, version);
  }

  @Get("hooks/:id/runs")
  @UseGuards(JwtAuthGuard)
  runs(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.hooks.runs(user, id, query);
  }
}
