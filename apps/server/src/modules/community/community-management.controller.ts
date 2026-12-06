import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CommunityManagementService } from "./community-management.service";
import { CommunityService } from "./community.service";
import { CreateCommunityDto, JoinRequestsDto, MemberDto, ReviewJoinDto, SectionDto, UpdateCommunityDto } from "./dto/manage-community.dto";

@Controller()
export class CommunityManagementController {
  constructor(private readonly management: CommunityManagementService, private readonly communities: CommunityService) {}

  @Post("communities")
  @UseGuards(JwtAuthGuard)
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateCommunityDto) {
    return this.management.create(user, dto);
  }

  @Patch("communities/:id")
  @UseGuards(JwtAuthGuard)
  update(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: UpdateCommunityDto) {
    return this.management.update(user, id, dto);
  }

  @Get("communities/:id/sections")
  sections(@Param("id", ParseIntPipe) id: number) {
    return this.management.sections(id);
  }

  @Get("communities/:id/manage/sections")
  @UseGuards(JwtAuthGuard)
  manageSections(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.management.sections(id, user);
  }

  @Post("communities/:id/sections")
  @UseGuards(JwtAuthGuard)
  createSection(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: SectionDto) {
    return this.management.saveSection(user, dto, { communityId: id });
  }

  @Patch("sections/:id")
  @UseGuards(JwtAuthGuard)
  updateSection(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: SectionDto) {
    return this.management.saveSection(user, dto, { sectionId: id });
  }

  @Post("communities/:id/leave")
  @UseGuards(JwtAuthGuard)
  leave(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.communities.leave(id, user);
  }

  @Get("communities/:id/join-requests")
  @UseGuards(JwtAuthGuard)
  joinRequests(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: JoinRequestsDto) {
    return this.management.joinRequests(user, id, query);
  }

  @Post("communities/:id/join-requests/:requestId/review")
  @UseGuards(JwtAuthGuard)
  review(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Param("requestId", ParseIntPipe) requestId: number, @Body() dto: ReviewJoinDto) {
    return this.management.review(user, id, requestId, dto);
  }

  @Get("communities/:id/members")
  members(@Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.management.members(undefined, id, query);
  }

  @Get("communities/:id/manage/members")
  @UseGuards(JwtAuthGuard)
  manageMembers(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.management.members(user, id, query);
  }

  @Patch("communities/:id/members/:userId")
  @UseGuards(JwtAuthGuard)
  updateMember(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Param("userId", ParseIntPipe) userId: number, @Body() dto: MemberDto) {
    return this.management.updateMember(user, id, userId, dto);
  }

  @Delete("communities/:id/members/:userId")
  @UseGuards(JwtAuthGuard)
  removeMember(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Param("userId", ParseIntPipe) userId: number) {
    return this.management.updateMember(user, id, userId, { status: "LEFT" });
  }
}
