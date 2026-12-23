import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { CommentPrediction, PredictionConfig } from "@perfectly/contracts";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { Post, Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { contentAttachmentData, FileService } from "../file/file.service";
import { HookService } from "../hooks/hook.service";
import { ModerationService } from "../moderation/moderation.service";
import { lockPost } from "../posts/post-lock";
import type { CommentDto, CreateCommentDto, DiscussionQueryDto } from "./interaction.dto";

export { lockPost } from "../posts/post-lock";

export const authorSelect = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const commentInclude = {
  author: { select: authorSelect },
  attachments: { orderBy: { displayOrder: "asc" }, select: { file: true } },
} as const satisfies Prisma.CommentInclude;
const visibility: Prisma.CommentWhereInput = {
  status: "PUBLISHED",
  OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }],
};

function publicComment(comment: Prisma.CommentGetPayload<{ include: typeof commentInclude }>, acceptedId?: number) {
  const { attachments, scoreTargetId, scoreValue, predictionOptionId, predictionOptionLabel, ...data } = comment;
  return { ...data, accepted: comment.id === acceptedId,
    ...(scoreTargetId !== null && scoreValue !== null ? { score: { targetId: scoreTargetId, score: scoreValue } } : {}),
    ...(predictionOptionId !== null && predictionOptionLabel !== null
      ? { prediction: { optionId: predictionOptionId, label: predictionOptionLabel } } : {}),
    attachments: attachments.map(({ file }) => contentAttachmentData(file, comment.status)) };
}

@Injectable()
export class InteractionService {
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly files: FileService, private readonly moderation: ModerationService,
    private readonly hooks: HookService,
  ) {}

  private async context(postId: number, user?: AuthUser) {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, status: "PUBLISHED" },
      include: { special: { select: { result: true } }, community: true, section: true },
    });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    const active = post.community.status === "NORMAL" && post.section.status === "NORMAL";
    const membership = user ? await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId: post.communityId, userId: user.sub } },
      select: { muted: true },
    }) : null;
    const comments = !post.commentsEnabled || !active ? { allowed: false, reason: "该帖子当前不接受评论" }
      : !user ? { allowed: false, signInRequired: true }
      : membership?.muted ? { allowed: false, reason: "你在该社区已被禁言" }
      : { allowed: true };
    const rating = !active ? { allowed: false, reason: "该帖子当前不接受评分" }
      : !user ? { allowed: false, signInRequired: true } : { allowed: true };
    return { post, comments, rating };
  }

  async state(postId: number, user?: AuthUser) {
    const { post, comments, rating } = await this.context(postId, user);
    const [commentCount, stats, mine] = await Promise.all([
      this.prisma.comment.count({ where: { postId, ...visibility } }),
      post.ratingEnabled ? this.prisma.postRating.aggregate({ where: { postId }, _avg: { score: true }, _count: { _all: true } }) : null,
      post.ratingEnabled && user ? this.prisma.postRating.findUnique({ where: { postId_userId: { postId, userId: user.sub } } }) : null,
    ]);
    return { commentCount, comments: { maxBodyLength: 4000, create: comments }, rating: stats ? {
      average: stats._avg.score, count: stats._count._all, minScore: 1, maxScore: 5, allowUpdate: true, myScore: mine?.score ?? null, submit: rating,
    } : null };
  }

  async discussion(postId: number, query: DiscussionQueryDto, user?: AuthUser) {
    const { post, comments } = await this.context(postId, user);
    const { page, pageSize, skip } = pagination(query);
    const where = { postId, ...visibility, parentId: query.parentId ?? null };
    const [items, total, canManage] = await Promise.all([
      this.prisma.comment.findMany({ where, skip, take: pageSize, orderBy: { id: "asc" },
        include: { ...commentInclude, _count: { select: { replies: { where: { status: "PUBLISHED" } } } } } }),
      this.prisma.comment.count({ where }),
      user ? this.permissions.canManageCommunity(user, post.communityId) : false,
    ]);
    const acceptedId = post.postType === "QNA" ? (post.special?.result as { commentId?: number } | null)?.commentId : undefined;
    return { items: items.map(({ _count, ...comment }) => {
      const own = user?.sub === comment.authorId;
      const { attachments, ...data } = publicComment(comment, acceptedId);
      return { ...data, attachments: [], liveAttachments: attachments, replyCount: _count.replies,
        actions: { reply: comments.allowed && comment.parentId === null, edit: own && comments.allowed, remove: own || canManage } };
    }), total, page, pageSize };
  }

  async writeResult(postId: number, comment: ReturnType<typeof publicComment> | null) {
    const commentCount = await this.prisma.comment.count({ where: { postId, ...visibility } });
    return { comment: comment ? { ...comment, attachments: [], liveAttachments: comment.attachments, replyCount: 0,
      actions: { reply: false, edit: false, remove: false } } : null, commentCount };
  }

  async mine(user: AuthUser, query: PaginationQueryDto) {
    const { page, pageSize, skip } = pagination(query);
    const where = { authorId: user.sub };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.comment.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, postId: true, body: true, status: true, createdAt: true,
          post: { select: { title: true, status: true, authorId: true } } } }),
      this.prisma.comment.count({ where }),
    ]);
    const reasons: Record<string, string> = { PENDING: "等待审核", HIDDEN: "已隐藏", DELETED: "已删除", PUBLISHED: "已发布" };
    return { items: items.map(({ post, status, body, ...comment }) => ({
      ...comment, body: status === "DELETED" ? null : body,
      postTitle: post.status === "PUBLISHED" || post.authorId === user.sub ? post.title : null,
      publicPost: post.status === "PUBLISHED", moderation: { result: status, reason: reasons[status] ?? status },
    })), total, page, pageSize };
  }

  async comments(postId: number, query: PaginationQueryDto) {
    const post = await this.prisma.post.findFirst({
      where: { id: postId, status: "PUBLISHED" }, include: { special: { select: { result: true } } },
    });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    const { page, pageSize, skip } = pagination(query);
    const where = { postId, ...visibility };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.comment.findMany({ where, skip, take: pageSize, orderBy: { id: "asc" }, include: commentInclude }),
      this.prisma.comment.count({ where }),
    ]);
    const result = post.special?.result as { commentId?: number } | null;
    return { items: items.map((item) => publicComment(item, result?.commentId)), total, page, pageSize };
  }

  async create(user: AuthUser, postId: number, dto: CreateCommentDto) {
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post || post.status !== "PUBLISHED") throw new NotFoundException("帖子不存在或不可见");
    if (dto.score && (post.postType !== "RATING" || dto.parentId != null)) {
      throw new BadRequestException("只有打分帖的一级评论可以附带评分");
    }
    const { predictionOptionId } = dto;
    if (predictionOptionId !== undefined && (post.postType !== "PREDICTION" || dto.parentId != null)) {
      throw new BadRequestException("只有竞猜帖的一级评论可以附带竞猜选项");
    }
    const prepared = await this.prepare(user, post, dto);
    const { comment, created } = await this.prisma.$transaction(async (tx) => {
      await lockPost(tx, postId);
      if (dto.score) {
        const entry = await tx.specialParticipation.findUnique({ where: { postId_userId: { postId, userId: user.sub } } });
        const scores = entry?.value as Record<string, number> | undefined;
        if (scores?.[dto.score.targetId] !== dto.score.score) throw new ConflictException("评分已变化，请刷新后再发布评论");
        const prior = await tx.comment.findFirst({
          where: { postId, authorId: user.sub, scoreTargetId: dto.score.targetId, status: { in: ["PUBLISHED", "PENDING"] } },
          orderBy: { id: "desc" }, include: commentInclude,
        });
        if (prior?.scoreValue === dto.score.score) return { comment: publicComment(prior), created: false };
      }
      const prediction = predictionOptionId === undefined ? undefined
        : await this.commentPrediction(tx, postId, user.sub, predictionOptionId);
      return { comment: await this.insert(tx, user, post, prepared, { score: dto.score, prediction }), created: true };
    }, { isolationLevel: "Serializable" });
    if (created) this.commentPublished(user, post, comment);
    return comment;
  }

  private async commentPrediction(tx: Prisma.TransactionClient, postId: number, userId: number, optionId: number): Promise<CommentPrediction> {
    const participation = await tx.specialParticipation.findUnique({
      where: { postId_userId: { postId, userId } }, select: { value: true },
    });
    if (!Array.isArray(participation?.value) || participation.value[0] !== optionId) {
      throw new ConflictException("请先提交该选项的预测，或刷新后再发布评论");
    }
    const special = await tx.specialPost.findUnique({ where: { postId }, select: { config: true } });
    const config = special?.config as Pick<PredictionConfig, "options"> | undefined;
    const option = config?.options?.find(({ id }) => id === optionId);
    if (!option) throw new ConflictException("竞猜选项已变化，请刷新后再发布评论");
    return { optionId, label: option.label };
  }

  commentPublished(user: AuthUser, post: Post, comment: { id: number; authorId: number; status: string }) {
    if (comment.status === "PUBLISHED") {
      void this.hooks.dispatch(post.communityId, "AFTER_COMMENT", { actor: user, post, comment });
    }
  }

  async prepare(user: AuthUser, post: Post, dto: CommentDto) {
    await this.assertCanComment(this.prisma, user, post.id);
    if (dto.parentId) await this.assertParent(this.prisma, post.id, dto.parentId);
    const body = dto.body?.trim() ?? "";
    const fileIds = [...new Set(dto.fileIds)];
    if (!body && !fileIds.length) throw new BadRequestException("评论正文与附件至少填写一项");
    const files = await this.files.attachable(this.prisma, fileIds, post.communityId, user.sub);
    const ref = { authorId: user.sub, targetType: "COMMENT" as const, communityId: post.communityId, sectionId: post.sectionId };
    const decision = await this.moderation.evaluate(ref, { body, attachments: files.map(({ name }) => name), directMedia: files });
    return { body, fileIds, parentId: dto.parentId, ref, decision };
  }

  async insert(tx: Prisma.TransactionClient, user: AuthUser, post: Post, prepared: Awaited<ReturnType<InteractionService["prepare"]>>,
    { score, prediction }: { score?: CreateCommentDto["score"]; prediction?: CommentPrediction } = {}) {
    const { body, fileIds, parentId, ref, decision } = prepared;
    await this.assertCanComment(tx, user, post.id);
    const parent = parentId ? await this.assertParent(tx, post.id, parentId) : null;
    await this.files.attachable(tx, fileIds, post.communityId, user.sub);
    const comment = await tx.comment.create({
      data: { postId: post.id, authorId: user.sub, parentId, body, status: this.moderation.contentStatus(decision),
        ...(score ? { scoreTargetId: score.targetId, scoreValue: score.score } : {}),
        ...(prediction ? { predictionOptionId: prediction.optionId, predictionOptionLabel: prediction.label } : {}),
        attachments: { create: fileIds.map((fileId, displayOrder) => ({ fileId, displayOrder })) } },
      include: commentInclude,
    });
    await this.moderation.record(tx, { ...ref, targetId: comment.id }, decision);
    if (comment.status === "PUBLISHED") await this.moderation.notifyCommentPublished(tx, post, comment, parent);
    return publicComment(comment);
  }

  async update(user: AuthUser, id: number, dto: CommentDto) {
    if (dto.parentId !== undefined) throw new BadRequestException("不能修改回复目标");
    if (dto.body === undefined && dto.fileIds === undefined) throw new BadRequestException("没有需要更新的评论内容");
    const comment = await this.prisma.comment.findUnique({ where: { id }, include: { post: true, ...commentInclude } });
    if (!comment || comment.status === "DELETED") throw new NotFoundException("评论不存在");
    if (comment.authorId !== user.sub) throw new ForbiddenException("只能修改自己的评论");
    if (comment.status === "HIDDEN") throw new ForbiddenException("已隐藏的评论需要由管理员处理");
    await this.assertCanComment(this.prisma, user, comment.postId);
    const oldFiles = comment.attachments.map(({ file }) => file.id);
    const fileIds = dto.fileIds === undefined ? oldFiles : [...new Set(dto.fileIds)];
    const body = dto.body?.trim() ?? comment.body;
    if (!body && !fileIds.length) throw new BadRequestException("评论正文与附件至少填写一项");
    const files = await this.files.attachable(this.prisma, fileIds, comment.post.communityId, user.sub, oldFiles);
    const ref = { authorId: user.sub, targetType: "COMMENT" as const, targetId: id, communityId: comment.post.communityId, sectionId: comment.post.sectionId };
    const decision = await this.moderation.evaluate(ref, { body, attachments: files.map(({ name }) => name), directMedia: files });
    const { updated, firstPublication } = await this.prisma.$transaction(async (tx) => {
      await lockPost(tx, comment.postId);
      await this.assertCanComment(tx, user, comment.postId);
      const parent = comment.parentId ? await this.assertParent(tx, comment.postId, comment.parentId) : null;
      await this.files.attachable(tx, fileIds, comment.post.communityId, user.sub, oldFiles);
      const changed = await tx.comment.updateMany({
        where: { id, updatedAt: comment.updatedAt, status: comment.status },
        data: { body, status: this.moderation.contentStatus(decision) },
      });
      if (!changed.count) throw new ConflictException("评论已更新，请刷新后再试");
      if (dto.fileIds !== undefined) {
        await tx.commentAttachment.deleteMany({ where: { commentId: id } });
        await tx.commentAttachment.createMany({ data: fileIds.map((fileId, displayOrder) => ({ commentId: id, fileId, displayOrder })) });
      }
      const firstPublication = comment.status === "PENDING" && decision.verdict === "PASS"
        && await this.moderation.isFirstPublication(tx, ref);
      await this.moderation.record(tx, ref, decision);
      const current = await tx.comment.findUniqueOrThrow({ where: { id }, include: commentInclude });
      if (firstPublication) await this.moderation.notifyCommentPublished(tx, comment.post, current, parent);
      return { updated: publicComment(current), firstPublication };
    }, { isolationLevel: "Serializable" });
    if (firstPublication) this.commentPublished(user, comment.post, updated);
    return updated;
  }

  async remove(user: AuthUser, id: number) {
    const comment = await this.prisma.comment.findUnique({ where: { id }, include: { post: true } });
    if (!comment || comment.status === "DELETED") throw new NotFoundException("评论不存在或已删除");
    const { communityId, sectionId } = comment.post;
    if (comment.authorId !== user.sub) {
      await this.permissions.assertCanManageCommunity(user, communityId);
      await this.moderation.review(user, id, { targetType: "COMMENT", verdict: "DELETE", reason: "管理员通过评论接口删除" });
      return comment.postId;
    }
    return this.prisma.$transaction(async (tx) => {
      await lockPost(tx, comment.postId);
      const changed = await tx.comment.updateMany({ where: { id, status: { not: "DELETED" } }, data: { status: "DELETED" } });
      if (!changed.count) throw new NotFoundException("评论不存在或已删除");
      await this.moderation.ownerDeleted(tx, { targetId: id, targetType: "COMMENT", authorId: user.sub, communityId, sectionId }, user);
      return comment.postId;
    });
  }

  async rate(user: AuthUser, postId: number, score: number) {
    return this.prisma.$transaction(async (tx) => {
      await lockPost(tx, postId);
      const post = await tx.post.findFirst({ where: { id: postId, status: "PUBLISHED" }, include: { community: true, section: true } });
      if (!post) throw new NotFoundException("帖子不存在或不可见");
      if (!post.ratingEnabled || post.community.status !== "NORMAL" || post.section.status !== "NORMAL") throw new ForbiddenException("该帖子当前不接受评分");
      await tx.postRating.upsert({ where: { postId_userId: { postId, userId: user.sub } }, create: { postId, userId: user.sub, score }, update: { score } });
      const rating = await tx.postRating.aggregate({ where: { postId }, _avg: { score: true }, _count: { _all: true } });
      return { score, average: rating._avg.score, count: rating._count._all, min: 1, max: 5 };
    });
  }

  async rating(user: AuthUser, postId: number) {
    const post = await this.prisma.post.findFirst({ where: { id: postId, status: "PUBLISHED" }, select: { ratingEnabled: true } });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    const [me, summary] = await Promise.all([
      this.prisma.postRating.findUnique({ where: { postId_userId: { postId, userId: user.sub } } }),
      this.prisma.postRating.aggregate({ where: { postId }, _avg: { score: true }, _count: { _all: true } }),
    ]);
    return { enabled: post.ratingEnabled, score: me?.score ?? null, average: summary._avg.score, count: summary._count._all, min: 1, max: 5 };
  }

  private async assertCanComment(tx: Prisma.TransactionClient, user: AuthUser, postId: number) {
    const post = await tx.post.findFirst({ where: { id: postId, status: "PUBLISHED" }, include: { community: true, section: true } });
    if (!post) throw new NotFoundException("帖子不存在或不可见");
    if (!post.commentsEnabled || post.community.status !== "NORMAL" || post.section.status !== "NORMAL") {
      throw new ForbiddenException("该帖子当前不接受评论");
    }
    const membership = await tx.communityMember.findUnique({ where: { communityId_userId: { communityId: post.communityId, userId: user.sub } } });
    if (membership?.muted) throw new ForbiddenException("你在该社区已被禁言");
  }

  private async assertParent(tx: Prisma.TransactionClient, postId: number, id: number) {
    const parent = await tx.comment.findFirst({ where: { id, postId, status: "PUBLISHED", parentId: null } });
    if (!parent) throw new BadRequestException("回复目标必须是当前帖子下可见的一级评论");
    return parent;
  }
}
