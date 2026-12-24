import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { setTimeout as delay } from "node:timers/promises";
import { PermissionService } from "../../common/permissions/permission.service";
import { dateRange, pagination } from "../../common/query";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { activePostingRules } from "../community/posting-rules";
import type { AuthUser } from "../auth/current-user.decorator";
import { contentAttachmentData, FileService } from "../file/file.service";
import { HookService } from "../hooks/hook.service";
import { ModerationService } from "../moderation/moderation.service";
import { CreatePostDto } from "./dto/create-post.dto";
import { ListPostsDto } from "./dto/list-posts.dto";
import { UpdatePostDto } from "./dto/update-post.dto";
import { parseSpecial, specialModerationText } from "./special-config";
import { publicAuthorPosts } from "./public-author-posts";

const visibleComments: Prisma.CommentWhereInput = {
  status: "PUBLISHED",
  OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }],
};

export const postSelect = {
  id: true, title: true, body: true, postType: true, status: true, createdAt: true, updatedAt: true,
  commentsEnabled: true,
  author: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
  community: { select: { id: true, name: true, slug: true } },
  section: { select: { id: true, name: true } },
  attachments: { orderBy: { displayOrder: "asc" }, select: { file: true } },
  tags: { select: { tag: true }, orderBy: { tagId: "asc" } },
  special: { select: { config: true, startsAt: true, endsAt: true, closedAt: true, cancelled: true, result: true } },
  _count: { select: { comments: { where: visibleComments } } },
} as const satisfies Prisma.PostSelect;

type PostResult = Prisma.PostGetPayload<{ select: typeof postSelect }>;

function serializePost(post: PostResult) {
  const { _count, tags, attachments, special, ...data } = post;
  return {
    ...data, body: post.body ?? "", tags: tags.map(({ tag }) => tag),
    attachments: attachments.map(({ file }) => contentAttachmentData(file, post.status)),
    special: post.postType === "QNA" && special ? { ...special, result: null } : special,
    commentCount: _count.comments,
  };
}

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly files: FileService, private readonly moderation: ModerationService,
    private readonly hooks: HookService,
  ) {}

  async list(query: ListPostsDto, user?: AuthUser) {
    if (query.communityId !== undefined) await this.permissions.assertCanReadCommunity(user, query.communityId);
    const keyword = query.keyword?.trim();
    const where: Prisma.PostWhereInput = {
      status: "PUBLISHED", communityId: query.communityId, sectionId: query.sectionId,
      ...(query.authorId === undefined ? {} : publicAuthorPosts(query.authorId)),
      community: { ...this.permissions.contentScope(user), ...(query.authorId !== undefined && { status: "NORMAL" }) },
      createdAt: dateRange(query.from, query.to),
      OR: keyword ? [{ title: { contains: keyword } }, { body: { contains: keyword } }] : undefined,
      AND: [...new Set(query.tags)].map((tagId) => ({ tags: { some: { tagId } } })),
    };
    return this.findMany(query, where);
  }

  async listMine(user: AuthUser, query: ListPostsDto) {
    return this.findMany(query, {
      authorId: user.sub, status: { not: "DELETED" },
      community: this.permissions.contentScope(user),
      communityId: query.communityId, sectionId: query.sectionId,
      createdAt: dateRange(query.from, query.to),
    });
  }

  async findMany(query: {page?:number; pageSize?:number}, where: Prisma.PostWhereInput,
    orderBy:Prisma.PostOrderByWithRelationInput[]=[{createdAt:'desc'},{id:'desc'}]) {
    const { page, pageSize, skip } = pagination(query);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({ where, orderBy, skip, take: pageSize, select: {
        ...postSelect, community: { select: { ...postSelect.community.select,
          hooks: { where: { enabled: true, deletedAt: null, event: "BEFORE_POST_VIEW" }, select: { id: true }, take: 1 },
        } },
      } }),
      this.prisma.post.count({ where }),
    ]);
    const scoredPosts = items.filter((post) => post.postType === "RATING" && post.special);
    const scores = scoredPosts.length
      ? await this.prisma.specialParticipation.findMany({
        where: { postId: { in: scoredPosts.map(({ id }) => id) } }, select: { postId: true, value: true },
      }) : [];
    const entries = new Map<number, Array<Record<string, number>>>();
    for (const { postId, value } of scores) {
      const records = entries.get(postId) ?? [];
      records.push(value as Record<string, number>);
      entries.set(postId, records);
    }
    return { items: items.map((post) => {
      const { hooks, ...community } = post.community;
      const response = serializePost({ ...post, community });
      // List and decoration previews never run a reading rule. Only expose a teaser there.
      if (hooks.length && response.body) {
        const text = Array.from(response.body);
        response.body = text.length > 120 ? text.slice(0, 120).join("") + "…" : "";
      }
      const config = post.postType === "RATING" ? post.special?.config as { options?: Array<{ id: number; label: string }> } | null : null;
      if (!config?.options) return response;
      const records = entries.get(post.id) ?? [];
      const targets = config.options.map((target) => {
        const values = records.flatMap((record) => typeof record[target.id] === "number" ? [record[target.id]] : []);
        return { ...target, count: values.length, average: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null };
      });
      return { ...response, scorePreview: { participants: records.length, targets } };
    }), total, page, pageSize };
  }

  private readonly visits = new Map<string, { expires: number; result: Promise<void> }>();
  private async read(post: PostResult, viewer: AuthUser, visitId?: string) {
    if (visitId !== undefined && (typeof visitId !== "string" || !/^[a-zA-Z0-9_-]{1,96}$/.test(visitId))) throw new BadRequestException("访问编号无效");
    const key = [viewer.sub, post.community.id, post.id, visitId].join(":");
    const now = Date.now();
    for (const [id, item] of this.visits) {
      if (item.expires > now && this.visits.size < 10000) break;
      this.visits.delete(id);
    }
    const previous = visitId && this.visits.get(key);
    if (previous) return previous.result;
    const result = (async () => {
      const event = { actor: viewer, post: { id: post.id, authorId: post.author.id, postType: post.postType } };
      const denied = await this.hooks.dispatch(post.community.id, "BEFORE_POST_VIEW", event);
      if (denied) throw new ForbiddenException(denied);
      await this.hooks.dispatch(post.community.id, "AFTER_POST_VIEW", event);
    })();
    if (visitId) this.visits.set(key, { result, expires: now + 120000 });
    return result;
  }

  async get(id: number, owner?: AuthUser, viewer?: AuthUser, visitId?: string) {
    const post = await this.prisma.post.findFirst({
      where: owner ? { id, authorId: owner.sub, status: { not: "DELETED" } } : { id, status: "PUBLISHED" },
      select: postSelect,
    });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    await this.permissions.assertCanReadCommunity(owner ?? viewer, post.community.id);
    const response = serializePost(post);
    const answer = post.postType === "QNA" ? post.special?.result as { commentId?: number } | null : null;
    if (response.special && answer?.commentId && await this.prisma.comment.count({
      where: { id: answer.commentId, postId: id, parentId: null, status: "PUBLISHED" },
    })) response.special.result = { commentId: answer.commentId };
    if (!owner && viewer) await this.read(post, viewer, visitId);
    return response;
  }

  // Only retry rolled-back writes. Moderation evaluation and callbacks run once per request.
  private async createTransaction<T>(write: (tx: Prisma.TransactionClient) => Promise<T>) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.prisma.$transaction(write, { isolationLevel: "Serializable" });
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error) || error.code !== "P2034" || attempt >= 3) throw error;
        await delay((10 + Math.random() * 20) * 2 ** attempt);
      }
    }
  }

  async create(authorId: number, user: AuthUser, dto: CreatePostDto) {
    const title = dto.title?.trim() || null;
    const body = dto.body?.trim() ?? "";
    const fileIds = [...new Set(dto.fileIds)];
    const tagIds = [...new Set(dto.tagIds)];
    this.assertPayload(title, body, fileIds, tagIds);
    const postType = dto.postType ?? "NORMAL";
    const special = parseSpecial(postType, dto.special);
    const section = await this.postingSection(user, dto.communityId, dto.sectionId);
    if (postType === "QNA" && !body) throw new BadRequestException("问答帖子必须填写问题");
    if (postType === "QNA" && dto.commentsEnabled === false) throw new BadRequestException("问答帖子必须开启评论以收集回答");
    this.checkRules(section.postingRules, postType);
    await this.validateTags(this.prisma, tagIds);
    const files = await this.files.attachable(this.prisma, fileIds, dto.communityId, authorId);
    const denied = await this.hooks.dispatch(dto.communityId, "BEFORE_POST_PUBLISH", {
      actor: user, post: { id: null, authorId, title, postType, sectionId: dto.sectionId },
    });
    if (denied) throw new ForbiddenException(denied);
    const ref = { authorId, communityId: dto.communityId, sectionId: dto.sectionId, targetType: "POST" as const };
    const decision = await this.moderation.evaluate(ref, { title, body, attachments: files.map(({ name }) => name), directMedia: files,
      activityText: specialModerationText(special?.config) });
    const result = await this.createTransaction(async (tx) => {
      const currentSection = await tx.section.findFirst({
        where: { id: dto.sectionId, communityId: dto.communityId, status: "NORMAL", community: { status: "NORMAL" } },
        include: { community: true },
      });
      if (!currentSection) throw new ConflictException("社区或分区状态已变化");
      await this.permissions.assertCanPost(user, currentSection.community, tx);
      const activeRules = this.checkRules(currentSection.postingRules, postType);
      const effectiveDecision = this.moderation.forSection(decision, activeRules?.reviewRequired === true);
      await this.validateTags(tx, tagIds);
      await this.files.attachable(tx, fileIds, dto.communityId, authorId);
      const post = await tx.post.create({
        data: {
          authorId, title, body, postType, communityId: dto.communityId, sectionId: dto.sectionId,
          status: this.moderation.contentStatus(effectiveDecision),
          commentsEnabled: dto.commentsEnabled ?? undefined,
          tags: { create: tagIds.map((tagId) => ({ tagId })) },
          attachments: { create: fileIds.map((fileId, displayOrder) => ({ fileId, displayOrder })) },
          ...(special ? { special: { create: special } } : {}),
        },
        select: postSelect,
      });
      await this.moderation.record(tx, { ...ref, targetId: post.id }, effectiveDecision, "create");
      return serializePost(post);
    });
    if (result.status === "PUBLISHED") {
      await this.hooks.dispatch(dto.communityId, "AFTER_POST_PUBLISH", {
        actor: user, post: { id: result.id, authorId, postType },
      });
    }
    return result;
  }

  async update(user: AuthUser, id: number, dto: UpdatePostDto) {
    if (Object.values(dto).every((value) => value === undefined)) throw new BadRequestException("没有需要更新的内容");
    const post = await this.prisma.post.findUnique({
      where: { id },
      include: {
        attachments: { orderBy: { displayOrder: "asc" }, select: { fileId: true } },
        tags: { select: { tagId: true } }, special: { include: { _count: { select: { entries: true } } } },
      },
    });
    if (!post || post.status === "DELETED") throw new NotFoundException("帖子不存在或已删除");
    await this.assertCanEdit(user, post, this.prisma);
    const currentSection = await this.postingSection(user, post.communityId, post.sectionId);
    const title = dto.title === undefined ? post.title : dto.title?.trim() || null;
    const body = dto.body === undefined ? post.body ?? "" : dto.body.trim();
    const previousFiles = (post.attachments ?? []).map(({ fileId }) => fileId);
    const previousTags = (post.tags ?? []).map(({ tagId }) => tagId);
    const fileIds = dto.fileIds === undefined ? previousFiles : [...new Set(dto.fileIds)];
    const tagIds = dto.tagIds === undefined ? previousTags : [...new Set(dto.tagIds)];
    if (post.postType === "QNA" && (!body || dto.commentsEnabled === false)) throw new BadRequestException("问答帖子必须填写问题并开启评论");
    this.assertPayload(title, body, fileIds, tagIds);
    if (dto.special !== undefined && post.special && (post.special._count.entries || post.special.closedAt)) {
      throw new ConflictException("已有参与记录或已结束的活动不能修改规则");
    }
    const special = dto.special === undefined ? null : parseSpecial(post.postType, dto.special);
    this.checkRules(currentSection.postingRules, post.postType);
    const ref = { targetType: "POST" as const, targetId: id, authorId: post.authorId, communityId: post.communityId, sectionId: post.sectionId };
    const files = await this.files.attachable(this.prisma, fileIds, post.communityId, user.sub, previousFiles);
    await this.validateTags(this.prisma, tagIds, previousTags);
    const contentChanged = dto.title !== undefined || dto.body !== undefined || dto.fileIds !== undefined || dto.special !== undefined;
    const decision = contentChanged ? await this.moderation.evaluate(ref, { title, body, attachments: files.map(({ name }) => name), directMedia: files,
      activityText: specialModerationText((special ?? post.special)?.config) }) : null;
    const { updated, firstPublication } = await this.prisma.$transaction(async (tx) => {
      await this.assertCanEdit(user, post, tx);
      const section = await this.postingSection(user, post.communityId, post.sectionId, tx);
      const rules = this.checkRules(section.postingRules, post.postType);
      await this.files.attachable(tx, fileIds, post.communityId, user.sub, previousFiles);
      await this.validateTags(tx, tagIds, previousTags);
      const effectiveDecision = decision && this.moderation.forSection(decision, rules?.reviewRequired === true);
      const changed = await tx.post.updateMany({
        where: { id, updatedAt: post.updatedAt, status: post.status },
        data: { title, body, commentsEnabled: dto.commentsEnabled ?? undefined,
          status: effectiveDecision && post.status !== "HIDDEN" ? this.moderation.contentStatus(effectiveDecision) : undefined },
      });
      if (!changed.count) throw new ConflictException("帖子已修改，请刷新后再试");
      if (dto.tagIds !== undefined) {
        await tx.postTag.deleteMany({ where: { postId: id } });
        await tx.postTag.createMany({ data: tagIds.map((tagId) => ({ postId: id, tagId })) });
      }
      if (dto.fileIds !== undefined) {
        await tx.postAttachment.deleteMany({ where: { postId: id } });
        await tx.postAttachment.createMany({ data: fileIds.map((fileId, displayOrder) => ({ postId: id, fileId, displayOrder })) });
      }
      if (special) {
        const state = await tx.specialPost.findUnique({ where: { postId: id }, include: { _count: { select: { entries: true } } } });
        if (state?._count.entries || state?.closedAt) throw new ConflictException("已有参与记录或已结束的活动不能修改规则");
        await tx.specialPost.update({ where: { postId: id }, data: special });
      }
      const firstPublication = post.status === "PENDING" && effectiveDecision?.verdict === "PASS"
        && await this.moderation.isFirstPublication(tx, ref);
      if (effectiveDecision) await this.moderation.record(tx, ref, post.status === "HIDDEN" ? { ...effectiveDecision, verdict: "HIDE" } : effectiveDecision);
      const updated = await tx.post.findUniqueOrThrow({ where: { id }, select: postSelect });
      return { updated: serializePost(updated), firstPublication };
    }, { isolationLevel: "Serializable" });
    if (firstPublication) this.moderation.dispatchPublication(ref);
    return updated;
  }

  async remove(user: AuthUser, id: number) {
    const post = await this.prisma.post.findUnique({ where: { id }, select: { authorId: true, communityId: true, sectionId: true, status: true } });
    if (!post || post.status === "DELETED") throw new NotFoundException("帖子不存在或已删除");
    if (post.authorId !== user.sub) {
      if (!(await this.permissions.canManageCommunity(user, post.communityId))) throw new ForbiddenException("只能删除自己发布的帖子");
      await this.moderation.review(user, id, { targetType: "POST", verdict: "DELETE", reason: "管理员通过帖子接口删除" });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.post.updateMany({ where: { id, status: { not: "DELETED" } }, data: { status: "DELETED" } });
      if (!result.count) throw new NotFoundException("帖子不存在或已删除");
      await this.moderation.ownerDeleted(tx, { ...post, targetId: id, targetType: "POST" }, user);
    });
  }

  private async assertCanEdit(user: AuthUser, post: { authorId: number; status: string; communityId: number }, tx: Prisma.TransactionClient) {
    if (post.authorId === user.sub && post.status !== "HIDDEN") return;
    if (!(await this.permissions.canManageCommunity(user, post.communityId, tx))) {
      throw new ForbiddenException(post.authorId === user.sub ? "已隐藏的帖子需要由管理员处理" : "只能修改自己发布的帖子");
    }
  }

  private async postingSection(user: AuthUser, communityId: number, sectionId: number, tx: Prisma.TransactionClient = this.prisma) {
    const community = await tx.community.findUnique({ where: { id: communityId } });
    if (!community) throw new NotFoundException("社区不存在");
    await this.permissions.assertCanPost(user, community, tx);
    const section = await tx.section.findFirst({ where: { id: sectionId, communityId, status: "NORMAL" } });
    if (!section) throw new BadRequestException("分区不属于当前社区或不可用");
    return section;
  }

  private assertPayload(title: string | null, body: string, fileIds: string[], tagIds: number[]) {
    if (!body && !fileIds.length) throw new BadRequestException("正文与附件至少填写一项");
    if (!title) throw new BadRequestException("请填写标题");
    if (tagIds.length > 5) throw new BadRequestException("单个帖子最多添加 5 个标签");
  }

  private async validateTags(tx: Prisma.TransactionClient, tagIds: number[], existing: number[] = []) {
    const added = tagIds.filter((tagId) => !existing.includes(tagId));
    if (added.length && await tx.tag.count({ where: { id: { in: added }, active: true } }) !== added.length) {
      throw new BadRequestException("标签不存在或已停用");
    }
  }

  private checkRules(input: Prisma.JsonValue, type: string) {
    const rules = activePostingRules(input);
    if (!rules) return;
    if (Array.isArray(rules.allowedTypes) && !rules.allowedTypes.includes(type)) throw new BadRequestException("该分区不允许发布此类帖子");
    return rules;
  }
}
