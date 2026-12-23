import { Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CommentDto, CreateCommentDto, DiscussionQueryDto, ParticipationDto, PostRatingDto, ResolveSpecialDto } from "./interaction.dto";
import { InteractionService } from "./interaction.service";
import { SpecialService } from "./special.service";

@Controller()
export class InteractionController {
  constructor(private readonly interaction: InteractionService, private readonly special: SpecialService,
    private readonly auth: JwtAuthGuard) {}

  private viewer(authorization: string | undefined) {
    return authorization?.startsWith("Bearer ") ? this.auth.authenticate(authorization.slice(7)).catch(() => undefined) : undefined;
  }

  @Get("posts/:id/interaction")
  async state(@Param("id", ParseIntPipe) id: number, @Headers("authorization") authorization?: string) {
    return this.interaction.state(id, await this.viewer(authorization));
  }

  @Get("posts/:id/discussion")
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
  comments(@Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.interaction.comments(id, query);
  }

  @Post("posts/:id/comments")
  @UseGuards(JwtAuthGuard)
  async comment(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: CreateCommentDto, @Query("view") view?: string) {
    const comment = await this.interaction.create(user, id, dto);
    return view === "discussion" ? this.interaction.writeResult(comment.postId, comment) : comment;
  }

  @Patch("comments/:id")
  @UseGuards(JwtAuthGuard)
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

  @Get("posts/:id/rating/me")
  @UseGuards(JwtAuthGuard)
  rating(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.interaction.rating(user, id);
  }

  @Post("posts/:id/rating")
  @UseGuards(JwtAuthGuard)
  rate(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: PostRatingDto) {
    return this.interaction.rate(user, id, dto.score);
  }

  @Get("posts/:id/special")
  specialDetails(@Param("id", ParseIntPipe) id: number) {
    return this.special.details(id);
  }

  @Get("posts/:id/special/me")
  @UseGuards(JwtAuthGuard)
  specialMe(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.special.details(id, user);
  }

  @Post("posts/:id/special/participate")
  @UseGuards(JwtAuthGuard)
  participate(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ParticipationDto) {
    return this.special.participate(user, id, dto);
  }

  @Post("posts/:id/special/resolve")
  @UseGuards(JwtAuthGuard)
  resolve(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ResolveSpecialDto) {
    return this.special.resolve(user, id, dto);
  }

  @Post("posts/:id/special/cancel")
  @UseGuards(JwtAuthGuard)
  cancel(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.special.resolve(user, id, {}, true);
  }
}
