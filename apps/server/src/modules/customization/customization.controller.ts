import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, UseGuards } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { BatchFieldValueDto, FieldDto, FieldValueDto, LeaderboardDto, ProfileCardDto, ThemeDto } from "./customization.dto";
import { CustomizationService } from "./customization.service";

@Controller("communities/:communityId")
export class CustomizationController {
  constructor(private readonly service: CustomizationService) {}

  @Get("theme")
  theme(@Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.theme(communityId);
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

  @Get("custom-fields")
  @UseGuards(JwtAuthGuard)
  fields(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.fields(communityId, user);
  }

  @Post("custom-fields")
  @UseGuards(JwtAuthGuard)
  createField(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: FieldDto) {
    return this.service.saveField(user, communityId, dto);
  }

  @Patch("custom-fields/:id")
  @UseGuards(JwtAuthGuard)
  updateField(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number, @Body() dto: FieldDto) {
    return this.service.saveField(user, communityId, dto, id);
  }

  @Get("profile-card")
  profileCard(@Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.profileCard(communityId);
  }

  @Put("profile-card")
  @UseGuards(JwtAuthGuard)
  configureProfileCard(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: ProfileCardDto) {
    return this.service.setProfileCard(user, communityId, dto.fieldIds);
  }

  @Get("profiles/:userId")
  profile(@Param("communityId", ParseIntPipe) communityId: number, @Param("userId", ParseIntPipe) userId: number) {
    return this.service.profile(communityId, userId);
  }

  @Get("profiles/:userId/fields")
  @UseGuards(JwtAuthGuard)
  profileFields(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("userId", ParseIntPipe) userId: number) {
    return this.service.profile(communityId, userId, user);
  }

  @Put("profiles/:userId/fields")
  @UseGuards(JwtAuthGuard)
  async setFields(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number,
    @Param("userId", ParseIntPipe) userId: number, @Body() dto: BatchFieldValueDto) {
    await this.service.setValues(user, communityId, userId, dto.values);
    return this.service.profile(communityId, userId, user);
  }

  @Put("profiles/:userId/fields/:fieldId")
  @UseGuards(JwtAuthGuard)
  setField(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("userId", ParseIntPipe) userId: number,
    @Param("fieldId", ParseIntPipe) fieldId: number, @Body() dto: FieldValueDto) {
    return this.service.setValue(user, communityId, userId, fieldId, dto.value);
  }

  @Get("leaderboards")
  boards(@Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.boards(communityId);
  }

  @Get("leaderboards/member")
  @UseGuards(JwtAuthGuard)
  memberBoards(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.boards(communityId, user);
  }

  @Get("manage/leaderboards")
  @UseGuards(JwtAuthGuard)
  allBoards(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number) {
    return this.service.manageBoards(user, communityId);
  }

  @Get("leaderboards/:id")
  board(@Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number) {
    return this.service.leaderboard(communityId, id);
  }

  @Get("leaderboards/:id/member")
  @UseGuards(JwtAuthGuard)
  memberBoard(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number) {
    return this.service.leaderboard(communityId, id, user);
  }

  @Post("leaderboards")
  @UseGuards(JwtAuthGuard)
  addBoard(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Body() dto: LeaderboardDto) {
    return this.service.saveBoard(user, communityId, dto);
  }

  @Patch("leaderboards/:id")
  @UseGuards(JwtAuthGuard)
  updateBoard(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number, @Body() dto: LeaderboardDto) {
    return this.service.saveBoard(user, communityId, dto, id);
  }

  @Delete("leaderboards/:id")
  @UseGuards(JwtAuthGuard)
  deleteBoard(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("id", ParseIntPipe) id: number) {
    return this.service.deleteBoard(user, communityId, id);
  }
}
