import { RequireCommunityContent } from "../../common/permissions/community-content.guard";
import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ThemeDto } from "../customization/customization.dto";
import { DecorationService } from "./decoration.service";

@Controller("communities/:communityId")
export class ThemeController {
  constructor(private readonly service: DecorationService) {}

  @Get("theme")
  @RequireCommunityContent()
  theme(@Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.theme(communityId);
  }

  @Get("manage/theme")
  @UseGuards(JwtAuthGuard)
  managedTheme(@Param("communityId", ParseIntPipe) communityId: number, @CurrentUser() user: AuthUser) {
    return this.service.theme(communityId, user);
  }

  @Post("theme/preview")
  @UseGuards(JwtAuthGuard)
  previewTheme(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: ThemeDto) {
    return this.service.setTheme(user, communityId, dto, true);
  }

  @Put("theme")
  @UseGuards(JwtAuthGuard)
  setTheme(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: ThemeDto) {
    return this.service.setTheme(user, communityId, dto);
  }

  @Delete("theme")
  @UseGuards(JwtAuthGuard)
  resetTheme(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.setTheme(user, communityId, null);
  }

}
