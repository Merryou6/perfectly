import { Body, Controller, Get, Param, ParseIntPipe, Patch, Query, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { SearchQueryDto } from "../../common/dto/search-query.dto";
import { AuthService } from "../auth/auth.service";
import { BrowserSessionCookies } from "../auth/browser-session-cookies";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { UserService } from "./user.service";

@Controller("users")
export class UserController {
  constructor(
    private readonly users: UserService,
    private readonly auth: AuthService,
    private readonly cookies: BrowserSessionCookies,
  ) {}

  @Get("search")
  @UseGuards(JwtAuthGuard)
  search(@Query() query: SearchQueryDto) {
    return this.users.search(query);
  }

  @Get(":id")
  profile(@Param("id", ParseIntPipe) id: number) {
    return this.users.publicProfile(id);
  }

  @Patch("me")
  @UseGuards(JwtAuthGuard)
  async updateProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateProfileDto,
  ) {
    await this.users.updateProfile(user.sub, dto);
    return this.auth.getProfile(user.sub);
  }

  @Patch("me/password")
  @UseGuards(JwtAuthGuard)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.auth.changePassword(user, dto);
    this.cookies.clear(request, response, user.sessionId);
    return this.cookies.send(request, response, session);
  }
}
