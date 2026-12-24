import { RequireCommunityContent } from "../../common/permissions/community-content.guard";
import {
  Body,
  Controller,
  Get,
  Delete,
  Headers,
  Patch,
  Query,
  Param,
  ParseIntPipe,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CommunityPageService } from "./community-page.service";
import {
  GeneratePageDto,
  PreviewPageDto,
  PublishVersionDto,
  PublishPageSchemaDto,
  RollbackPageDto,
  SavePageSchemaDto,
  SuggestCardActionDto,
} from "./dto/save-page-schema.dto";

@Controller("communities/:communityId/pages/:pageKey")
export class CommunityPageController {
  constructor(private readonly pages: CommunityPageService, private readonly auth: JwtAuthGuard) {}

  @Get()
  @RequireCommunityContent()
  async getPublished(
    @Param("communityId", ParseIntPipe) communityId: number,
    @Param("pageKey") pageKey: string,
    @Headers("authorization") auth?: string,
  ) {
    return this.pages.getPublished(communityId, pageKey, await this.viewer(auth));
  }

  @Post("drafts")
  @UseGuards(JwtAuthGuard)
  generate(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string, @Body() dto: GeneratePageDto) {
    return this.pages.generate(communityId, pageKey, user, dto);
  }

  @Get("cards/:cardId/data")
  @RequireCommunityContent()
  async cardData(@Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string, @Param("cardId") cardId: string,
    @Query() query: PaginationQueryDto, @Headers("authorization") auth?: string) {
    return this.pages.readCard(communityId, pageKey, cardId, await this.viewer(auth), query.page ?? 1, false);
  }

  @Post("cards/:cardId/action")
  @RequireCommunityContent()
  async action(@Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string, @Param("cardId") cardId: string,
    @Headers("authorization") auth?: string) {
    return this.pages.readCard(communityId, pageKey, cardId, await this.viewer(auth), 1, true);
  }

  private viewer(auth?: string) {
    return auth?.startsWith("Bearer ") ? this.auth.authenticate(auth.slice(7)) : undefined;
  }

  @Get("resources")
  @UseGuards(JwtAuthGuard)
  resources(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string) {
    return this.pages.bindingResources(communityId, pageKey, user);
  }

  @Post("preview-data")
  @UseGuards(JwtAuthGuard)
  previewData(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string,
    @Body() dto: SavePageSchemaDto) {
    return this.pages.previewData(communityId, pageKey, user, dto.schema);
  }

  @Post("action-suggestion")
  @UseGuards(JwtAuthGuard)
  suggestAction(@CurrentUser() user: AuthUser, @Param("communityId", ParseIntPipe) communityId: number, @Param("pageKey") pageKey: string,
    @Body() dto: SuggestCardActionDto) {
    return this.pages.suggestAction(communityId, pageKey, user, dto.card, dto.prompt);
  }

  @Get("draft")
  @UseGuards(JwtAuthGuard)
  getDraft(
    @CurrentUser() user: AuthUser,
    @Param("communityId", ParseIntPipe) communityId: number,
    @Param("pageKey") pageKey: string,
  ) {
    return this.pages.getDraftState(communityId, pageKey, user);
  }

  @Put("draft")
  @UseGuards(JwtAuthGuard)
  saveDraft(
    @CurrentUser() user: AuthUser,
    @Param("communityId", ParseIntPipe) communityId: number,
    @Param("pageKey") pageKey: string,
    @Body() dto: SavePageSchemaDto,
  ) {
    return this.pages.saveDraft(communityId, pageKey, user, dto.schema);
  }

  @Post("publish")
  @UseGuards(JwtAuthGuard)
  publish(
    @CurrentUser() user: AuthUser,
    @Param("communityId", ParseIntPipe) communityId: number,
    @Param("pageKey") pageKey: string,
    @Body() dto: PublishPageSchemaDto,
  ) {
    return this.pages.publish(communityId, pageKey, user, dto);
  }

  @Post("rollback")
  @UseGuards(JwtAuthGuard)
  rollback(
    @CurrentUser() user: AuthUser,
    @Param("communityId", ParseIntPipe) communityId: number,
    @Param("pageKey") pageKey: string,
    @Body() dto: RollbackPageDto,
  ) {
    return this.pages.rollback(communityId, pageKey, user, dto);
  }
}


@Controller("community-pages/:pageId")
@UseGuards(JwtAuthGuard)
export class CommunityPageVersionController {
  constructor(private readonly pages: CommunityPageService) {}

  @Get("versions/:versionId")
  version(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Param("versionId", ParseIntPipe) versionId: number) {
    return this.pages.versionDetail(user, pageId, versionId);
  }

  @Patch("drafts/:versionId")
  save(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Param("versionId", ParseIntPipe) versionId: number, @Body() dto: SavePageSchemaDto) {
    return this.pages.editVersion(user, pageId, versionId, dto.schema);
  }

  @Delete("drafts/:versionId")
  discard(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Param("versionId", ParseIntPipe) versionId: number) {
    return this.pages.discardVersion(user, pageId, versionId);
  }

  @Post("preview")
  preview(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Body() dto: PreviewPageDto) {
    return this.pages.preview(user, pageId, dto);
  }

  @Post("publish")
  publish(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Body() dto: PublishVersionDto) {
    return this.pages.publishVersion(user, pageId, dto);
  }

  @Post("rollback")
  rollback(@CurrentUser() user: AuthUser, @Param("pageId", ParseIntPipe) pageId: number, @Body() dto: RollbackPageDto) {
    return this.pages.rollbackVersion(user, pageId, dto);
  }
}
