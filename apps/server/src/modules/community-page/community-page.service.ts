import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  BackendCommunityPageDraftState as CommunityPageDraftState,
  BackendCommunityPageSchema as CommunityPageSchema,
  BackendPageVersionSummary as PageVersionSummary,
  BackendPublishedCommunityPage as PublishedCommunityPage,
} from "@perfectly/contracts";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import { AiRequestError, AiService } from "../ai/ai.service";
import { lockCommunity } from "../community/community-management.service";
import { CardResourcesService } from "./card-resources.service";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { GeneratePageDto, PreviewPageDto, PublishPageSchemaDto, PublishVersionDto, RollbackPageDto } from "./dto/save-page-schema.dto";
import {
  defaultCommunityPageSchema,
  safeCommunityPageSchema,
  validateCommunityPageSchema,
} from "./page-schema.validator";

const PAGE_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;

const versionSelect = {
  id: true,
  versionNo: true,
  status: true,
  changeSummary: true,
  modelProvider: true,
  modelName: true,
  publishedAt: true,
  createdAt: true,
  createdBy: {
    select: {
      id: true,
      displayName: true,
    },
  },
} as const;

@Injectable()
export class CommunityPageService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionService,
    private readonly resources: CardResourcesService,
    private readonly ai: AiService,
  ) {}

  async getPublished(
    communityId: number,
    pageKey: string,
    user?: AuthUser,
  ): Promise<PublishedCommunityPage | null> {
    this.validatePageKey(pageKey);
    const page = await this.prisma.communityPage.findUnique({
      where: { communityId_pageKey: { communityId, pageKey } },
      select: {
        id: true,
        pageKey: true,
        currentVersion: {
          select: {
            versionNo: true,
            schemaJson: true,
            publishedAt: true,
          },
        },
      },
    });
    if (!page?.currentVersion?.publishedAt) return null;

    const fallback = defaultCommunityPageSchema({
      name: "社区",
      description: "社区页面正在完善。",
    });
    return {
      pageId: page.id,
      pageKey: page.pageKey,
      versionNo: page.currentVersion.versionNo,
      schema: await this.resources.visibleSchema(communityId, safeCommunityPageSchema(page.currentVersion.schemaJson, fallback), user),
      publishedAt: page.currentVersion.publishedAt.toISOString(),
    };
  }

  async getDraftState(
    communityId: number,
    pageKey: string,
    user: AuthUser,
  ): Promise<CommunityPageDraftState> {
    this.validatePageKey(pageKey);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { name: true, description: true },
    });
    if (!community) throw new NotFoundException("社区不存在");

    const page = await this.prisma.communityPage.findUnique({
      where: { communityId_pageKey: { communityId, pageKey } },
      select: {
        id: true,
        pageKey: true,
        draftSchema: true,
        currentVersion: {
          select: {
            id: true,
            versionNo: true,
            schemaJson: true,
            publishedAt: true,
          },
        },
        versions: {
          where: { publishedAt: null },
          orderBy: { versionNo: "desc" },
          take: 12,
          select: versionSelect,
        },
      },
    });

    // Draft attempts must not use up the history reserved for published releases.
    const publishedVersions = page ? await this.prisma.communityPageVersion.findMany({
      where: { pageId: page.id, publishedAt: { not: null } },
      orderBy: { versionNo: "desc" },
      take: 12,
      select: versionSelect,
    }) : [];
    const versionsById = new Map([...(page?.versions ?? []), ...publishedVersions].map((version) => [version.id, version]));
    const versions = [...versionsById.values()].sort((a, b) => b.versionNo - a.versionNo);

    const fallback = defaultCommunityPageSchema(community);
    const publishedSchema = page?.currentVersion?.schemaJson
      ? safeCommunityPageSchema(page.currentVersion.schemaJson, fallback)
      : null;
    const draftSchema = page?.draftSchema
      ? safeCommunityPageSchema(page.draftSchema, publishedSchema ?? fallback)
      : publishedSchema ?? fallback;

    return {
      pageId: page?.id ?? null,
      pageKey,
      draftSchema,
      published:
        page?.currentVersion?.publishedAt
          ? {
              pageId: page.id,
              pageKey,
              versionNo: page.currentVersion.versionNo,
              schema: publishedSchema ?? fallback,
              publishedAt: page.currentVersion.publishedAt.toISOString(),
            }
          : null,
      versions: versions.map((version) => this.toVersionSummary(version)),
    };
  }

  async bindingResources(communityId: number, pageKey: string, user: AuthUser) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    this.validatePageKey(pageKey);
    const [fields, leaderboards, sections] = await Promise.all([
      this.prisma.customField.findMany({ where: { communityId, active: true, public: true }, select: { id: true, name: true } }),
      this.prisma.leaderboard.findMany({ where: { communityId, active: true, field: { active: true, public: true } }, select: { id: true, name: true, public: true } }),
      this.prisma.section.findMany({ where: { communityId, status: "NORMAL" }, select: { id: true, name: true } }),
    ]);
    return { fields, leaderboards, sections };
  }

  async suggestAction(communityId: number, pageKey: string, user: AuthUser, input: Record<string, unknown>, rawPrompt: string) {
    const { sections } = await this.bindingResources(communityId, pageKey, user);
    if (input.type !== "action") throw new BadRequestException("仅动作卡片可以生成动作建议");
    const prompt = rawPrompt.trim();
    if (!prompt) throw new BadRequestException("请输入动作需求");

    // Normalize the existing card; ignore its old action, which may be unfinished.
    const base = validateCommunityPageSchema({ version: 1, theme: { accent: "forest" },
      cards: [{ ...input, action: "browse-posts", actionParams: undefined }] });
    const current = base.cards[0];
    const posts = await this.prisma.post.findMany({ where: { communityId, status: "PUBLISHED" },
      select: { id: true, title: true, sectionId: true }, orderBy: { id: "desc" }, take: 20 });
    const guidance = {
      "browse-posts": "定位到本社区帖子列表，不写入数据",
      "publish-post": "打开本社区发帖表单；真正发布仍需用户另行确认和具备发帖权限",
      "join-community": "发起本社区加入流程；登录和成员规则仍由服务端校验",
      "filter-posts": "按本社区目标分区筛选；必须提供 sectionId",
      "view-post": "打开本社区公开帖子；必须提供 postId",
      refresh: "重新读取所绑定数据；必须已有合法绑定",
    };
    try {
      const result = await this.ai.generate("CARDS",
        "只返回 JSON {action,actionParams?,summary,unsupported?}。为指定卡片生成一个现有白名单动作，不生成页面或代码，不发布或执行动作。只引用所给资源 ID，不能满足时 action=null 并说明。actionParams 只能包含 postId 和 sectionId。不得声称授予任何权限。",
        { purpose: "card-action", request: prompt, pageKey, card: current, actions: guidance, resources: { sections, posts } },
      ) as { action?: unknown; actionParams?: unknown; summary?: unknown; unsupported?: unknown } | null;
      if (typeof result?.summary !== "string" || !result.summary.trim() || result.summary.length > 255) {
        throw new AiRequestError("INVALID_OUTPUT", "模型没有生成有效动作说明");
      }
      const summary = result.summary.trim();
      const unsupported = Array.isArray(result.unsupported)
        ? result.unsupported.filter((item): item is string => typeof item === "string").slice(0, 10).map((item) => item.slice(0, 160)) : [];
      const model = this.ai.metadata("CARDS");
      if (result.action === null && unsupported.length) return { status: "UNSUPPORTED", summary, unsupported, model };
      const suggested = validateCommunityPageSchema({ ...base, cards: [{ ...current, enabled: true,
        action: result.action, actionParams: result.actionParams }] });
      await this.resources.validate(communityId, suggested);
      const { action, actionParams } = suggested.cards[0];
      if (!action) throw new AiRequestError("INVALID_OUTPUT", "模型没有生成有效动作");
      return { status: "DRAFT", action, actionParams, summary, unsupported, model, scope: guidance[action] };
    } catch (error) {
      if (error instanceof AiRequestError) throw new ServiceUnavailableException(error.message);
      throw error;
    }
  }

  async previewData(communityId: number, pageKey: string, user: AuthUser, input: unknown) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    this.validatePageKey(pageKey);
    const schema = validateCommunityPageSchema(input);
    await this.resources.validate(communityId, schema);
    return Promise.all(schema.cards.filter((card) => card.binding && card.enabled !== false).map(async (card) => ({
      cardId: card.id, data: await this.resources.data(communityId, card, 1, user, true),
    })));
  }

  async saveDraft(
    communityId: number,
    pageKey: string,
    user: AuthUser,
    schemaInput: unknown,
  ) {
    this.validatePageKey(pageKey);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const schema = validateCommunityPageSchema(schemaInput);
    await this.resources.validate(communityId, schema);
    await this.prisma.communityPage.upsert({
      where: { communityId_pageKey: { communityId, pageKey } },
      update: { draftSchema: schema as unknown as object },
      create: {
        communityId,
        pageKey,
        draftSchema: this.json(schema),
      },
    });
    return this.getDraftState(communityId, pageKey, user);
  }

  async publish(
    communityId: number,
    pageKey: string,
    user: AuthUser,
    dto: PublishPageSchemaDto,
  ) {
    this.validatePageKey(pageKey);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const schema = validateCommunityPageSchema(dto.schema);
    await this.resources.validate(communityId, schema);
    await this.publishSchema(
      communityId,
      pageKey,
      user.sub,
      schema,
      dto.changeSummary?.trim() || "发布社区卡片页面",
    );
    return this.getDraftState(communityId, pageKey, user);
  }

  async rollback(
    communityId: number,
    pageKey: string,
    user: AuthUser,
    dto: RollbackPageDto,
  ) {
    this.validatePageKey(pageKey);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const page = await this.prisma.communityPage.findUnique({
      where: { communityId_pageKey: { communityId, pageKey } },
      select: { id: true },
    });
    if (!page) throw new NotFoundException("卡片页面不存在");

    const version = await this.prisma.communityPageVersion.findFirst({
      where: { id: dto.versionId, pageId: page.id, status: { in: ["PUBLISHED", "ARCHIVED"] }, publishedAt: { not: null } },
      select: { versionNo: true, schemaJson: true, promptText: true, modelProvider: true, modelName: true, unsupported: true },
    });
    if (!version) throw new NotFoundException("目标版本不存在");

    const schema = validateCommunityPageSchema(version.schemaJson);
    await this.resources.validate(communityId, schema);
    await this.publishSchema(
      communityId,
      pageKey,
      user.sub,
      schema,
      dto.changeSummary?.trim() || `回滚到版本 ${version.versionNo}`,
      version,
    );
    return this.getDraftState(communityId, pageKey, user);
  }

  async generate(communityId: number, pageKey: string, user: AuthUser, dto: GeneratePageDto) {
    const base = await this.getDraftState(communityId, pageKey, user);
    const prompt = dto.prompt.trim();
    if (!prompt) throw new BadRequestException("请输入页面需求");
    let source = base.draftSchema;
    if (dto.baseVersionId !== undefined) {
      const version = await this.prisma.communityPageVersion.findFirst({
        where: { id: dto.baseVersionId, page: { communityId, pageKey } },
      });
      if (!version) throw new NotFoundException("基线版本不存在");
      source = validateCommunityPageSchema(version.schemaJson);
    }
    const [boards, fields, sections] = await Promise.all([
      this.prisma.leaderboard.findMany({ where: { communityId, active: true, field: { active: true, public: true } }, select: { id: true, name: true, public: true } }),
      this.prisma.customField.findMany({ where: { communityId, active: true, public: true }, select: { id: true, name: true, key: true } }),
      this.prisma.section.findMany({ where: { communityId, status: "NORMAL" }, select: { id: true, name: true } }),
    ]);
    try {
      const output = await this.ai.generate("CARDS",
        "仅返回 JSON {schema, summary:string, unsupported:string[]}。schema 为 {version:1,theme:{accent:forest|ocean|amber},layout?:{type:stack|grid,columns:1|2|3},cards:[{id,type:hero|notice|stats|action,title,body,action,enabled?:boolean,access?:public|members,binding?:{source:community|posts|members|leaderboard|custom-fields,resourceId?,sectionId?,query?,order?,limit?,fields?,hideWhenEmpty?},actionParams?:{postId?,sectionId?}}]}。动作允许 publish-post,join-community,browse-posts,view-post,refresh,filter-posts。不要输出 HTML、CSS 或 JavaScript。超出能力时用 unsupported 说明，不虚构资源标识。",
        { request: prompt, pageKey, base: source, resources: { boards, fields, sections } },
      ) as { schema?: unknown; summary?: unknown; unsupported?: unknown } | null;
      if (typeof output?.summary !== "string" || !output.summary.trim() || output.summary.length > 255) {
        throw new AiRequestError("INVALID_OUTPUT", "模型没有生成有效变更摘要");
      }
      const unsupported = Array.isArray(output.unsupported)
        ? output.unsupported.filter((item): item is string => typeof item === "string").slice(0, 10).map((item) => item.slice(0, 160))
        : [];
      if (output.schema === null && unsupported.length) {
        return { versionId: null, status: "UNSUPPORTED", changeSummary: output.summary, unsupported };
      }
      const schema = validateCommunityPageSchema(output.schema);
      await this.resources.validate(communityId, schema);
      const model = this.ai.metadata("CARDS");
      const changeSummary = output.summary;
      const draft = await this.prisma.$transaction(async (tx) => {
        await lockCommunity(tx, communityId);
        const page = await tx.communityPage.upsert({
          where: { communityId_pageKey: { communityId, pageKey } },
          create: { communityId, pageKey }, update: {},
        });
        const versionNo = await this.nextVersion(tx, page.id);
        return tx.communityPageVersion.create({
          data: { pageId: page.id, versionNo, status: "DRAFT", schemaJson: this.json(schema), createdById: user.sub,
            promptText: prompt, modelProvider: model.provider, modelName: model.modelName, changeSummary, unsupported },
        });
      });
      return { pageId: draft.pageId, versionId: draft.id, status: draft.status, schema, changeSummary, model, unsupported, diff: this.diff(source, schema) };
    } catch (error) {
      if (error instanceof AiRequestError) throw new ServiceUnavailableException(error.message);
      throw error;
    }
  }

  async preview(user: AuthUser, pageId: number, dto: PreviewPageDto) {
    const page = await this.managedPage(user, pageId);
    const version = dto.versionId === undefined ? null : await this.version(pageId, dto.versionId);
    const published = page.currentVersion?.schemaJson;
    const schema = validateCommunityPageSchema(dto.schema ?? version?.schemaJson ?? page.draftSchema ?? published
      ?? defaultCommunityPageSchema(page.community));
    await this.resources.validate(page.communityId, schema);
    const data = await Promise.all(schema.cards.filter((card) => card.binding && card.enabled !== false).map(async (card) => ({
      cardId: card.id, data: await this.resources.data(page.communityId, card, 1, user, true),
    })));
    return { schema, data, diff: this.diff(published ? validateCommunityPageSchema(published) : null, schema) };
  }

  async editVersion(user: AuthUser, pageId: number, versionId: number, input: unknown) {
    const page = await this.managedPage(user, pageId);
    const schema = validateCommunityPageSchema(input);
    await this.resources.validate(page.communityId, schema);
    const affected = await this.prisma.communityPageVersion.updateMany({
      where: { id: versionId, pageId, status: "DRAFT" }, data: { schemaJson: this.json(schema) },
    });
    if (!affected.count) throw new ConflictException("仅能编辑当前页面的草稿版本");
    return { pageId, versionId, schema, status: "DRAFT" };
  }

  async discardVersion(user: AuthUser, pageId: number, versionId: number) {
    await this.managedPage(user, pageId);
    const affected = await this.prisma.communityPageVersion.updateMany({ where: { id: versionId, pageId, status: "DRAFT" }, data: { status: "ARCHIVED" } });
    if (!affected.count) throw new ConflictException("仅能删除当前页面的草稿版本");
    return null;
  }

  async versionDetail(user: AuthUser, pageId: number, versionId: number) {
    await this.managedPage(user, pageId);
    const version = await this.version(pageId, versionId);
    const schema = validateCommunityPageSchema(version.schemaJson);
    const previous = await this.prisma.communityPageVersion.findFirst({
      where: { pageId, versionNo: { lt: version.versionNo }, publishedAt: { not: null } },
      orderBy: { versionNo: "desc" }, select: { versionNo: true, schemaJson: true },
    });
    const baseline = previous ? validateCommunityPageSchema(previous.schemaJson) : null;
    return { ...version, schema, previous: previous && baseline ? { versionNo: previous.versionNo, schema: baseline } : null,
      diff: this.diff(baseline, schema) };
  }

  async publishVersion(user: AuthUser, pageId: number, dto: PublishVersionDto) {
    const page = await this.managedPage(user, pageId);
    const version = dto.versionId === undefined ? null : await this.version(pageId, dto.versionId);
    if (version && version.status !== "DRAFT") throw new ConflictException("请使用回滚接口恢复历史版本");
    const schema = validateCommunityPageSchema(dto.schema ?? version?.schemaJson ?? page.draftSchema);
    await this.resources.validate(page.communityId, schema);
    await this.publishSchema(page.communityId, page.pageKey, user.sub, schema, dto.changeSummary?.trim() || version?.changeSummary || "发布社区卡片页面", version ?? undefined, version ?? undefined);
    return this.getDraftState(page.communityId, page.pageKey, user);
  }

  async rollbackVersion(user: AuthUser, pageId: number, dto: RollbackPageDto) {
    const page = await this.managedPage(user, pageId);
    return this.rollback(page.communityId, page.pageKey, user, dto);
  }

  async readCard(communityId: number, key: string, cardId: string, user: AuthUser | undefined, page: number, action: boolean) {
    const published = await this.getPublished(communityId, key, user);
    const card = published?.schema.cards.find(({ id }) => id === cardId);
    if (!card) throw new NotFoundException("卡片不存在");
    return action ? this.resources.action(communityId, card, user) : this.resources.data(communityId, card, page, user);
  }

  private async managedPage(user: AuthUser, id: number) {
    const page = await this.prisma.communityPage.findUnique({
      where: { id }, include: { community: { select: { name: true, description: true } }, currentVersion: true },
    });
    if (!page) throw new NotFoundException("页面不存在");
    await this.permissions.assertCanManageCommunity(user, page.communityId);
    return page;
  }

  private async version(pageId: number, id: number) {
    const version = await this.prisma.communityPageVersion.findFirst({ where: { id, pageId } });
    if (!version) throw new NotFoundException("版本不存在");
    return version;
  }

  private json(schema: CommunityPageSchema) {
    return JSON.parse(JSON.stringify(schema)) as Prisma.InputJsonValue;
  }

  private diff(base: CommunityPageSchema | null, current: CommunityPageSchema) {
    const previous = new Map(base?.cards.map((card) => [card.id, card]));
    const next = new Map(current.cards.map((card) => [card.id, card]));
    return {
      added: [...next.keys()].filter((id) => !previous.has(id)),
      removed: [...previous.keys()].filter((id) => !next.has(id)),
      changed: [...next.keys()].filter((id) => previous.has(id) && JSON.stringify(previous.get(id)) !== JSON.stringify(next.get(id))),
      layoutChanged: JSON.stringify(base?.layout) !== JSON.stringify(current.layout),
      themeChanged: base?.theme.accent !== current.theme.accent,
      orderChanged: [...previous.keys()].filter((id) => next.has(id)).join(",") !== [...next.keys()].filter((id) => previous.has(id)).join(","),
    };
  }

  private async nextVersion(tx: Prisma.TransactionClient, pageId: number) {
    const current = await tx.communityPageVersion.aggregate({ where: { pageId }, _max: { versionNo: true } });
    return (current._max.versionNo ?? 0) + 1;
  }

  private async publishSchema(
    communityId: number,
    pageKey: string,
    userId: number,
    schema: CommunityPageSchema,
    changeSummary: string,
    metadata?: { promptText: string | null; modelProvider: string | null; modelName: string | null; unsupported: Prisma.JsonValue },
    draft?: { id: number; updatedAt: Date },
  ) {
    await this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const page = await tx.communityPage.upsert({
        where: { communityId_pageKey: { communityId, pageKey } },
        update: {},
        create: { communityId, pageKey },
        select: { id: true, currentVersionId: true },
      });
      if (draft) {
        const archived = await tx.communityPageVersion.updateMany({
          where: { id: draft.id, pageId: page.id, status: "DRAFT", updatedAt: draft.updatedAt },
          data: { status: "ARCHIVED" },
        });
        if (!archived.count) throw new ConflictException("草稿已更新，请重新预览后发布");
      }
      const versionNo = await this.nextVersion(tx, page.id);
      const version = await tx.communityPageVersion.create({
        data: {
          pageId: page.id,
          versionNo,
          schemaJson: this.json(schema),
          promptText: metadata?.promptText,
          modelProvider: metadata?.modelProvider,
          modelName: metadata?.modelName,
          unsupported: metadata?.unsupported === null ? undefined : metadata?.unsupported,
          changeSummary,
          status: "PUBLISHED",
          createdById: userId,
          publishedAt: new Date(),
        },
        select: { id: true },
      });
      if (page.currentVersionId) {
        await tx.communityPageVersion.update({ where: { id: page.currentVersionId }, data: { status: "ARCHIVED" } });
      }
      await tx.communityPage.update({
        where: { id: page.id },
        data: {
          currentVersionId: version.id,
          draftSchema: this.json(schema),
        },
      });
    });
  }

  private toVersionSummary(version: {
    id: number;
    versionNo: number;
    status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
    changeSummary: string | null;
    modelProvider: string | null;
    modelName: string | null;
    publishedAt: Date | null;
    createdAt: Date;
    createdBy: { id: number; displayName: string };
  }): PageVersionSummary {
    return {
      id: version.id,
      versionNo: version.versionNo,
      status: version.status,
      changeSummary: version.changeSummary,
      model: version.modelProvider && version.modelName ? { provider: version.modelProvider, name: version.modelName } : null,
      createdBy: version.createdBy,
      publishedAt: version.publishedAt?.toISOString() ?? null,
      createdAt: version.createdAt.toISOString(),
    };
  }

  private validatePageKey(pageKey: string) {
    if (!PAGE_KEY_PATTERN.test(pageKey)) {
      throw new BadRequestException("页面标识不合法");
    }
  }
}
