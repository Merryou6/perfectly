import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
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
  commentsEnabled: true, ratingEnabled: true,
  author: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
  community: { select: { id: true, name: true, slug: true } },
  section: { select: { id: true, name: true } },
  attachments: { orderBy: { displayOrder: "asc" }, select: { file: true } },
  tags: { select: { tag: true }, orderBy: { tagId: "asc" } },
  special: { select: { config: true, startsAt: true, endsAt: true, closedAt: true, cancelled: true, result: true } },
  _count: { select: { comments: { where: visibleComments } } },
} as const satisfies Prisma.PostSelect;

type PostResult = Prisma.PostGetPayload<{ select: typeof postSelect }>;

function serializePost(post: PostResult, rating?: { average: number | null; count: number }) {
  const { _count, tags, attachments, special, ...data } = post;
  return {
    ...data, body: post.body ?? "", tags: tags.map(({ tag }) => tag),
    attachments: attachments.map(({ file }) => contentAttachmentData(file, post.status)),
    special: post.postType === "QNA" && special ? { ...special, result: null } : special,
    commentCount: _count.comments, rating: rating ?? { average: null, count: 0 },
  };
}

@Injectable()
export class PostsService {
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly files: FileService, private readonly moderation: ModerationService,
    private readonly hooks: HookService,
  ) {}

  async list(query: ListPostsDto) {
    const keyword = query.keyword?.trim();
    const where: Prisma.PostWhereInput = {
      status: "PUBLISHED", communityId: query.communityId, sectionId: query.sectionId,
      ...(query.authorId === undefined ? {} : publicAuthorPosts(query.authorId)),
      createdAt: dateRange(query.from, query.to),
      OR: keyword ? [{ title: { contains: keyword } }, { body: { contains: keyword } }] : undefined,
      AND: [...new Set(query.tags)].map((tagId) => ({ tags: { some: { tagId } } })),
    };
    return this.findMany(query, where);
  }

  async listMine(user: AuthUser, query: ListPostsDto) {
    return this.findMany(query, {
      authorId: user.sub, status: { not: "DELETED" },
      communityId: query.communityId, sectionId: query.sectionId,
      createdAt: dateRange(query.from, query.to),
    });
  }

  private async findMany(query: ListPostsDto, where: Prisma.PostWhereInput) {
    const { page, pageSize, skip } = pagination(query);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.post.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: pageSize, select: postSelect }),
      this.prisma.post.count({ where }),
    ]);
    const scoredPosts = items.filter((post) => post.postType === "RATING" && post.special);
    const [ratings, scores] = await Promise.all([
      this.prisma.postRating.groupBy({
        by: ["postId"], where: { postId: { in: items.map(({ id }) => id) } }, _avg: { score: true }, _count: { _all: true },
      }),
      scoredPosts.length ? this.prisma.specialParticipation.findMany({
        where: { postId: { in: scoredPosts.map(({ id }) => id) } }, select: { postId: true, value: true },
      }) : [],
    ]);
    const byPost = new Map(ratings.map((item) => [item.postId, { average: item._avg.score, count: item._count._all }]));
    const entries = new Map<number, Array<Record<string, number>>>();
    for (const { postId, value } of scores) {
      const records = entries.get(postId) ?? [];
      records.push(value as Record<string, number>);
      entries.set(postId, records);
    }
    return { items: items.map((post) => {
      const response = serializePost(post, byPost.get(post.id));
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

  async get(id: number, owner?: AuthUser, viewer?: AuthUser) {
    const post = await this.prisma.post.findFirst({
      where: owner ? { id, authorId: owner.sub, status: { not: "DELETED" } } : { id, status: "PUBLISHED" },
      select: postSelect,
    });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    if (!owner) {
      const event = { actor: viewer, post: { id, authorId: post.author.id, postType: post.postType } };
      const denied = await this.hooks.dispatch(post.community.id, "BEFORE_POST_VIEW", event);
      if (denied) throw new ForbiddenException(denied);
      void this.hooks.dispatch(post.community.id, "AFTER_POST_VIEW", event);
    }
    const rating = await this.prisma.postRating.aggregate({ where: { postId: id }, _avg: { score: true }, _count: { _all: true } });
    const response = serializePost(post, { average: rating._avg.score, count: rating._count._all });
    const answer = post.postType === "QNA" ? post.special?.result as { commentId?: number } | null : null;
    if (response.special && answer?.commentId && await this.prisma.comment.count({
      where: { id: answer.commentId, postId: id, parentId: null, status: "PUBLISHED" },
    })) response.special.result = { commentId: answer.commentId };
    return response;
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
    this.checkRules(section.postingRules, postType, { title, body, attachments: fileIds.length, tags: tagIds.length });
    await this.validateTags(this.prisma, tagIds);
    const files = await this.files.attachable(this.prisma, fileIds, dto.communityId, authorId);
    const ref = { authorId, communityId: dto.communityId, sectionId: dto.sectionId, targetType: "POST" as const };
    const decision = await this.moderation.evaluate(ref, { title, body, attachments: files.map(({ name }) => name), directMedia: files,
      activityText: specialModerationText(special?.config) });
    const result = await this.prisma.$transaction(async (tx) => {
      const currentSection = await tx.section.findFirst({
        where: { id: dto.sectionId, communityId: dto.communityId, status: "NORMAL", community: { status: "NORMAL" } },
        include: { community: true },
      });
      if (!currentSection) throw new ConflictException("社区或分区状态已变化");
      await this.permissions.assertCanPost(user, currentSection.community, tx);
      const activeRules = this.checkRules(currentSection.postingRules, postType, { title, body, attachments: fileIds.length, tags: tagIds.length });
      const effectiveDecision = this.moderation.forSection(decision, activeRules?.reviewRequired === true);
      await this.validateTags(tx, tagIds);
      await this.files.attachable(tx, fileIds, dto.communityId, authorId);
      const post = await tx.post.create({
        data: {
          authorId, title, body, postType, communityId: dto.communityId, sectionId: dto.sectionId,
          status: this.moderation.contentStatus(effectiveDecision),
          commentsEnabled: dto.commentsEnabled ?? undefined, ratingEnabled: dto.ratingEnabled ?? undefined,
          tags: { create: tagIds.map((tagId) => ({ tagId })) },
          attachments: { create: fileIds.map((fileId, displayOrder) => ({ fileId, displayOrder })) },
          ...(special ? { special: { create: special } } : {}),
        },
        select: postSelect,
      });
      await this.moderation.record(tx, { ...ref, targetId: post.id }, effectiveDecision);
      return serializePost(post);
    }, { isolationLevel: "Serializable" });
    if (result.status === "PUBLISHED") {
      void this.hooks.dispatch(dto.communityId, "AFTER_POST_PUBLISH", {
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
    const payload = { title, body, attachments: fileIds.length, tags: tagIds.length };
    this.checkRules(currentSection.postingRules, post.postType, payload);
    const ref = { targetType: "POST" as const, targetId: id, authorId: post.authorId, communityId: post.communityId, sectionId: post.sectionId };
    const files = await this.files.attachable(this.prisma, fileIds, post.communityId, user.sub, previousFiles);
    await this.validateTags(this.prisma, tagIds, previousTags);
    const contentChanged = dto.title !== undefined || dto.body !== undefined || dto.fileIds !== undefined || dto.special !== undefined;
    const decision = contentChanged ? await this.moderation.evaluate(ref, { title, body, attachments: files.map(({ name }) => name), directMedia: files,
      activityText: specialModerationText((special ?? post.special)?.config) }) : null;
    const { updated, firstPublication } = await this.prisma.$transaction(async (tx) => {
      await this.assertCanEdit(user, post, tx);
      const section = await this.postingSection(user, post.communityId, post.sectionId, tx);
      const rules = this.checkRules(section.postingRules, post.postType, payload);
      await this.files.attachable(tx, fileIds, post.communityId, user.sub, previousFiles);
      await this.validateTags(tx, tagIds, previousTags);
      const effectiveDecision = decision && this.moderation.forSection(decision, rules?.reviewRequired === true);
      const changed = await tx.post.updateMany({
        where: { id, updatedAt: post.updatedAt, status: post.status },
        data: { title, body, commentsEnabled: dto.commentsEnabled ?? undefined, ratingEnabled: dto.ratingEnabled ?? undefined,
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
    if (!body && !title) throw new BadRequestException("只发布附件时请填写标题");
    if (tagIds.length > 5) throw new BadRequestException("单个帖子最多添加 5 个标签");
  }

  private async validateTags(tx: Prisma.TransactionClient, tagIds: number[], existing: number[] = []) {
    const added = tagIds.filter((tagId) => !existing.includes(tagId));
    if (added.length && await tx.tag.count({ where: { id: { in: added }, active: true } }) !== added.length) {
      throw new BadRequestException("标签不存在或已停用");
    }
  }

  private checkRules(input: Prisma.JsonValue, type: string, fields: { title: string | null; body: string; attachments: number; tags: number }) {
    const rules = activePostingRules(input);
    if (!rules) return;
    if (Array.isArray(rules.allowedTypes) && !rules.allowedTypes.includes(type)) throw new BadRequestException("该分区不允许发布此类帖子");
    const labels = { title: "标题", body: "正文", attachments: "附件", tags: "标签" } as const;
    for (const field of Array.isArray(rules.requiredFields) ? rules.requiredFields : []) {
      if (typeof field === "string" && Object.hasOwn(fields, field) && !fields[field as keyof typeof fields]) {
        throw new BadRequestException(`该分区要求填写${labels[field as keyof typeof labels]}`);
      }
    }
    return rules;
  }
}
