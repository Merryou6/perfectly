import { Body, Controller, Get, Header, Param, ParseIntPipe, ParseUUIDPipe, Patch, Query, Req, Res, UploadedFiles, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileFieldsInterceptor } from "@nestjs/platform-express";
import type { Request, Response } from "express";
import { SearchQueryDto } from "../../common/dto/search-query.dto";
import { Type } from "class-transformer";
import { IsInt, IsOptional, Min } from "class-validator";
import { PermissionService } from "../../common/permissions/permission.service";
import { AuthService } from "../auth/auth.service";
import { BrowserSessionCookies } from "../auth/browser-session-cookies";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { UpdateProfileDto } from "./dto/update-profile.dto";
import { UserService } from "./user.service";
import { memberProfileInput, ProfilePinDto } from "./dto/member-profile.dto";
import { MemberProfileService, profileImageLimit, type ProfileUploads } from "./member-profile.service";

class UserSearchDto extends SearchQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  driveCommunityId?: number;
}

@Controller("users")
export class UserController {
  constructor(
    private readonly users: UserService,
    private readonly auth: AuthService,
    private readonly cookies: BrowserSessionCookies,
    private readonly profiles: MemberProfileService,
    private readonly jwt: JwtAuthGuard,
    private readonly permissions: PermissionService,
  ) {}

  @Get("search")
  @UseGuards(JwtAuthGuard)
  async search(@Query() query: UserSearchDto, @CurrentUser() user: AuthUser) {
    if (query.driveCommunityId !== undefined) {
      await this.permissions.assertCanReadCommunity(user, query.driveCommunityId);
      await this.permissions.assertCanManageCommunity(user, query.driveCommunityId);
    }
    return this.users.search(query, query.driveCommunityId);
  }

  @Get(":id")
  profile(@Param("id", ParseIntPipe) id: number) {
    return this.users.publicProfile(id);
  }

  @Get("me/profile")
  @UseGuards(JwtAuthGuard)
  @Header("Cache-Control", "no-store")
  ownMemberProfile(@CurrentUser() user: AuthUser) {
    return this.profiles.getOwn(user.sub);
  }

  @Get(":id/profile")
  async memberProfile(@Param("id", ParseIntPipe) id: number, @Req() request: Request) {
    return this.profiles.get(id, await this.jwt.optional(request.headers.authorization));
  }

  @Get("profile-images/:id")
  async profileImage(@Param("id", new ParseUUIDPipe({ version: "4" })) id: string, @Res() response: Response) {
    const image = await this.profiles.image(id);
    response.set({ "Content-Type": image.mimeType, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
    response.send(Buffer.from(image.content));
  }

  @Patch("me/profile")
  @UseGuards(JwtAuthGuard)
  @Header("Cache-Control", "no-store")
  @UseInterceptors(FileFieldsInterceptor([{ name: "avatar", maxCount: 1 }, { name: "cover", maxCount: 1 }], {
    limits: { fileSize: profileImageLimit + 1, files: 2, fields: 1, fieldSize: 4096, parts: 4 },
  }))
  editMemberProfile(@CurrentUser() user: AuthUser, @Body("profile") input: unknown, @UploadedFiles() files: ProfileUploads) {
    return this.profiles.save(user.sub, memberProfileInput(input), files ?? {});
  }

  @Patch("me/profile/pin")
  @UseGuards(JwtAuthGuard)
  pin(@CurrentUser() user: AuthUser, @Body() input: ProfilePinDto) {
    return this.profiles.pin(user.sub, input.postId);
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
