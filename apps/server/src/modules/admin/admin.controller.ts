import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Query, UseGuards } from "@nestjs/common";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { AccountStatusDto, StatisticsQueryDto, UserQueryDto } from "./admin.dto";
import { AdminService } from "./admin.service";

@Controller("admin")
@UseGuards(JwtAuthGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get("users")
  users(@CurrentUser() user: AuthUser, @Query() query: UserQueryDto) {
    return this.admin.users(user, query);
  }

  @Get("users/:id")
  account(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.admin.user(user, id);
  }

  @Patch("users/:id/status")
  status(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: AccountStatusDto) {
    return this.admin.status(user, id, dto.status, dto.reason);
  }

  @Delete("users/:id")
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.admin.status(user, id, "DELETED", "平台管理员注销账号");
  }

  @Get("statistics")
  statistics(@CurrentUser() user: AuthUser, @Query() query: StatisticsQueryDto) {
    return this.admin.statistics(user, query);
  }
}
