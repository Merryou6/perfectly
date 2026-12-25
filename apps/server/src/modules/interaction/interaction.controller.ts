import { RequireCommunityContent } from "../../common/permissions/community-content.guard";
import { Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CommentDto, CreateCommentDto, DiscussionQueryDto, ParticipationDto, ResolveSpecialDto } from "./interaction.dto";
import { InteractionService } from "./interaction.service";
import { SpecialService } from "./special.service";

@Controller()
export class InteractionController {
  constructor(private readonly interaction: InteractionService, private readonly special: SpecialService,
    private readonly auth: JwtAuthGuard) {}

  private viewer(authorization: string | undefined) {
    return this.auth.optional(authorization);
  }

  @Get("posts/:id/interaction")
  @RequireCommunityContent("post")
  async state(@Param("id", ParseIntPipe) id: number, @Headers("authorization") authorization?: string) {
    return this.interaction.state(id, await this.viewer(authorization));
  }

  @Get("posts/:id/discussion")
  @RequireCommunityContent("post")
  async discussion(@Param("id", ParseIntPipe) id: number, @Query() query: DiscussionQueryDto,
    @Headers("authorization") authorization?: string) {
    return this.interaction.discussion(id, query, await this.viewer(authorization));
  }

  @Get("comments/mine")
  @UseGuards(JwtAuthGuard)
  mine(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.interaction.mine(user, query);
  }

  @Get("posts/:id/comments")
  @RequireCommunityContent("post")
  comments(@Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.interaction.comments(id, query);
  }

  @Post("posts/:id/comments")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("post")
  async comment(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: CreateCommentDto, @Query("view") view?: string) {
    const comment = await this.interaction.create(user, id, dto);
    return view === "discussion" ? this.interaction.writeResult(comment.postId, comment) : comment;
  }

  @Patch("comments/:id")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("comment")
  async update(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: CommentDto, @Query("view") view?: string) {
    const comment = await this.interaction.update(user, id, dto);
    return view === "discussion" ? this.interaction.writeResult(comment.postId, comment) : comment;
  }

  @Delete("comments/:id")
  @UseGuards(JwtAuthGuard)
  async remove(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query("view") view?: string) {
    const postId = await this.interaction.remove(user, id);
    return view === "discussion" ? this.interaction.writeResult(postId, null) : null;
  }

  @Get("posts/:id/special")
  @RequireCommunityContent("post")
  specialDetails(@Param("id", ParseIntPipe) id: number) {
    return this.special.details(id);
  }

  @Get("posts/:id/special/me")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("post")
  specialMe(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.special.details(id, user);
  }

  @Post("posts/:id/special/participate")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("post")
  participate(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ParticipationDto) {
    return this.special.participate(user, id, dto);
  }

  @Post("posts/:id/special/resolve")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("post")
  resolve(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ResolveSpecialDto) {
    return this.special.resolve(user, id, dto);
  }

  @Post("posts/:id/special/cancel")
  @UseGuards(JwtAuthGuard)
  @RequireCommunityContent("post")
  cancel(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.special.resolve(user, id, {}, true);
  }
}
