import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import { IsInt, Min } from "class-validator";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ModerationPolicyDto, ModerationPolicyScopeDto, ModerationPreviewDto, ModerationQueryDto, ReviewDto, SensitiveWordDto, TargetDto } from "./moderation.dto";
import { ModerationService } from "./moderation.service";

class WordScopeDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  communityId: number;
}

@Controller()
@UseGuards(JwtAuthGuard)
export class ModerationController {
  constructor(private readonly service: ModerationService) {}

  @Get("moderation")
  list(@CurrentUser() user: AuthUser, @Query() query: ModerationQueryDto) {
    return this.service.list(user, query);
  }

  @Get("admin/contents")
  contents(@CurrentUser() user: AuthUser, @Query() query: ModerationQueryDto) {
    return this.service.list(user, query);
  }

  @Get("moderation/:id")
  detail(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: TargetDto) {
    return this.service.detail(user, query.targetType, id);
  }

  @Get("moderation/:id/ai-review")
  aiReview(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: TargetDto) {
    return this.service.aiReviews(user, query.targetType, id, true);
  }

  @Get("moderation/:id/ai-reviews")
  aiReviews(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: TargetDto) {
    return this.service.aiReviews(user, query.targetType, id, false);
  }

  @Post("moderation/:id/review")
  review(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ReviewDto) {
    return this.service.review(user, id, dto);
  }

  @Get("communities/:id/moderation")
  getPolicy(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: ModerationPolicyScopeDto) {
    return this.service.getPolicy(user, id, query.scope);
  }

  @Get("communities/:id/moderation/blocked")
  blocked(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: PaginationQueryDto) {
    return this.service.blocked(user, id, query);
  }

  @Post("communities/:id/moderation/preview")
  preview(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: ModerationPolicyScopeDto, @Body() dto: ModerationPreviewDto) {
    return this.service.preview(user, id, query.scope ?? "CONTENT", dto);
  }

  @Put("communities/:id/moderation")
  putPolicy(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Query() query: ModerationPolicyScopeDto, @Body() dto: ModerationPolicyDto) {
    return this.service.putPolicy(user, id, dto, query.scope);
  }

  @Get("sensitive-words")
  words(@CurrentUser() user: AuthUser, @Query() query: WordScopeDto) {
    return this.service.words(user, query.communityId);
  }

  @Post("sensitive-words")
  addWord(@CurrentUser() user: AuthUser, @Query() query: WordScopeDto, @Body() dto: SensitiveWordDto) {
    return this.service.saveWord(user, query.communityId, dto);
  }

  @Patch("sensitive-words/:id")
  editWord(@CurrentUser() user: AuthUser, @Query() query: WordScopeDto, @Param("id", ParseIntPipe) id: number, @Body() dto: SensitiveWordDto) {
    return this.service.saveWord(user, query.communityId, dto, id);
  }

  @Delete("sensitive-words/:id")
  deleteWord(@CurrentUser() user: AuthUser, @Query() query: WordScopeDto, @Param("id", ParseIntPipe) id: number) {
    return this.service.deleteWord(user, query.communityId, id);
  }
}
