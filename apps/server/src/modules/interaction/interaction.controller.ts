import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CommentDto, ParticipationDto, PostRatingDto, ResolveSpecialDto } from "./interaction.dto";
import { InteractionService } from "./interaction.service";
import { SpecialService } from "./special.service";

@Controller()
export class InteractionController {
  constructor(private readonly interaction: InteractionService, private readonly special: SpecialService) {}

  @Get("posts/:id/comments")
  comments(@Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.interaction.comments(id, query);
  }

  @Post("posts/:id/comments")
  @UseGuards(JwtAuthGuard)
  comment(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: CommentDto) {
    return this.interaction.create(user, id, dto);
  }

  @Patch("comments/:id")
  @UseGuards(JwtAuthGuard)
  update(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: CommentDto) {
    return this.interaction.update(user, id, dto);
  }

  @Delete("comments/:id")
  @UseGuards(JwtAuthGuard)
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.interaction.remove(user, id);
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
