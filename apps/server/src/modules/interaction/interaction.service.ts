import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { Post, Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { attachmentData, FileService } from "../file/file.service";
import { HookService } from "../hooks/hook.service";
import { ModerationService } from "../moderation/moderation.service";
import type { CommentDto } from "./interaction.dto";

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
  const { attachments, ...data } = comment;
  return { ...data, accepted: comment.id === acceptedId, attachments: attachments.map(({ file }) => attachmentData(file)) };
}

export async function lockPost(tx: Prisma.TransactionClient, id: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM post WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException("帖子不存在");
}

@Injectable()
export class InteractionService {
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly files: FileService, private readonly moderation: ModerationService,
    private readonly hooks: HookService,
  ) {}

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

  async create(user: AuthUser, postId: number, dto: CommentDto) {
    const post = await this.prisma.post.findUnique({ where: { id: postId } });
    if (!post || post.status !== "PUBLISHED") throw new NotFoundException("帖子不存在或不可见");
    const prepared = await this.prepare(user, post, dto);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockPost(tx, postId);
      return this.insert(tx, user, post, prepared);
    }, { isolationLevel: "Serializable" });
    this.commentPublished(user, post, result);
    return result;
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
    const decision = await this.moderation.evaluate(ref, { body, attachments: files.map(({ name }) => name) });
    return { body, fileIds, parentId: dto.parentId, ref, decision };
  }

  async insert(tx: Prisma.TransactionClient, user: AuthUser, post: Post, prepared: Awaited<ReturnType<InteractionService["prepare"]>>) {
    const { body, fileIds, parentId, ref, decision } = prepared;
    await this.assertCanComment(tx, user, post.id);
    const parent = parentId ? await this.assertParent(tx, post.id, parentId) : null;
    await this.files.attachable(tx, fileIds, post.communityId, user.sub);
    const comment = await tx.comment.create({
      data: { postId: post.id, authorId: user.sub, parentId, body, status: this.moderation.contentStatus(decision),
        attachments: { create: fileIds.map((fileId, displayOrder) => ({ fileId, displayOrder })) } },
      include: commentInclude,
    });
    await this.moderation.record(tx, { ...ref, targetId: comment.id }, decision);
    const recipient = parent?.authorId ?? post.authorId;
    if (comment.status === "PUBLISHED" && recipient !== user.sub) {
      await tx.notification.create({
        data: { userId: recipient, kind: "NEW_COMMENT", message: parent ? "有人回复了你的评论" : "你的帖子有新评论", data: { postId: post.id, commentId: comment.id } },
      });
    }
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
    const decision = await this.moderation.evaluate(ref, { body, attachments: files.map(({ name }) => name) });
    return this.prisma.$transaction(async (tx) => {
      await lockPost(tx, comment.postId);
      await this.assertCanComment(tx, user, comment.postId);
      if (comment.parentId) await this.assertParent(tx, comment.postId, comment.parentId);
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
      await this.moderation.record(tx, ref, decision);
      const current = await tx.comment.findUniqueOrThrow({ where: { id }, include: commentInclude });
      return publicComment(current);
    }, { isolationLevel: "Serializable" });
  }

  async remove(user: AuthUser, id: number) {
    const comment = await this.prisma.comment.findUnique({ where: { id }, include: { post: true } });
    if (!comment || comment.status === "DELETED") throw new NotFoundException("评论不存在或已删除");
    const { communityId, sectionId } = comment.post;
    if (comment.authorId !== user.sub) {
      await this.permissions.assertCanManageCommunity(user, communityId);
      await this.moderation.review(user, id, { targetType: "COMMENT", verdict: "DELETE", reason: "管理员通过评论接口删除" });
      return null;
    }
    return this.prisma.$transaction(async (tx) => {
      const changed = await tx.comment.updateMany({ where: { id, status: { not: "DELETED" } }, data: { status: "DELETED" } });
      if (!changed.count) throw new NotFoundException("评论不存在或已删除");
      await this.moderation.ownerDeleted(tx, { targetId: id, targetType: "COMMENT", authorId: user.sub, communityId, sectionId }, user);
      return null;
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
