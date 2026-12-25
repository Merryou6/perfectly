import { Body, Controller, Get, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthService } from "./auth.service";
import { BrowserSessionCookies } from "./browser-session-cookies";
import { CurrentUser, type AuthUser } from "./current-user.decorator";
import { BrowserSessionDto, LogoutDto } from "./dto/browser-session.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookies: BrowserSessionCookies,
    private readonly authGuard: JwtAuthGuard,
  ) {}

  @Post("register")
  async register(@Body() dto: RegisterDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    if (dto.autoLogin !== undefined) this.cookies.requireOrigin(request);
    return this.cookies.send(request, response, await this.authService.register(dto));
  }

  @Post("login")
  async login(@Body() dto: LoginDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    if (dto.autoLogin !== undefined) this.cookies.requireOrigin(request);
    return this.cookies.send(request, response, await this.authService.login(dto));
  }

  @Post("refresh")
  async refresh(@Body() { sessionId }: BrowserSessionDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    const value = this.cookies.read(request, sessionId);
    return this.cookies.send(request, response, await this.authService.refresh(sessionId, value));
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthUser) {
    return this.authService.getProfile(user.sub);
  }

  @Post("logout")
  async logout(@Body() dto: LogoutDto, @Req() request: Request, @Res({ passthrough: true }) response: Response) {
    if (dto?.sessionId) {
      const value = this.cookies.read(request, dto.sessionId);
      if (value) await this.authService.logoutBrowserSession(dto.sessionId, value);
      this.cookies.clear(request, response, dto.sessionId);
      return null;
    }
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith("Bearer ")) throw new UnauthorizedException("请先登录");
    const user = await this.authGuard.authenticate(authorization.slice(7));
    await this.authService.logout(user);
    this.cookies.clear(request, response, user.sessionId);
    return null;
  }
}
