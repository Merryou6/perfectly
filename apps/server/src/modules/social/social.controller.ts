import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsInt, Min } from "class-validator";
import { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { pagination } from "../../common/query";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { CurrentUser, type AuthUser } from "../auth/current-user.decorator";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";

class FriendDto {
  @IsInt()
  @Min(1)
  userId: number;
}

class ReviewFriendDto {
  @IsIn(["APPROVED", "REJECTED"])
  status: "APPROVED" | "REJECTED";
}

const profile = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const participants = { requester: { select: profile }, recipient: { select: profile } } as const;

@Injectable()
export class SocialService {
  constructor(private readonly prisma: PrismaService) {}

  async friends(user: AuthUser, query: PaginationQueryDto, requests = false) {
    const { page, pageSize, skip } = pagination(query);
    const where = { OR: [{ requesterId: user.sub }, { recipientId: user.sub }], status: requests ? "PENDING" : "APPROVED" };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.friendship.findMany({ where, include: participants, orderBy: { id: "desc" }, skip, take: pageSize }),
      this.prisma.friendship.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async request(user: AuthUser, userId: number) {
    if (user.sub === userId) throw new BadRequestException("不能添加自己为好友");
    const recipient = await this.prisma.user.findFirst({ where: { id: userId, status: "ACTIVE" }, select: { id: true } });
    if (!recipient) throw new NotFoundException("用户不存在或不可用");
    const lowerUserId = Math.min(user.sub, userId);
    const upperUserId = Math.max(user.sub, userId);
    const where = { lowerUserId_upperUserId: { lowerUserId, upperUserId } };
    try {
      return await this.prisma.$transaction(async (tx) => {
        const current = await tx.friendship.findUnique({ where });
        if (current?.status === "APPROVED" || current?.status === "PENDING") return current;
        const data = { requesterId: user.sub, recipientId: userId, status: "PENDING" };
        const friendship = current
          ? await tx.friendship.update({ where: { id: current.id, status: current.status }, data })
          : await tx.friendship.create({ data: { ...data, lowerUserId, upperUserId } });
        await tx.notification.create({
          data: { userId, kind: "FRIEND_REQUEST", message: "你收到一条好友申请", data: { friendshipId: friendship.id, requesterId: user.sub } },
        });
        return friendship;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025"].includes(error.code)) {
        const saved = await this.prisma.friendship.findUnique({ where });
        if (saved?.status === "PENDING" || saved?.status === "APPROVED") return saved;
        throw new ConflictException("好友关系已更新，请重试");
      }
      throw error;
    }
  }

  async review(user: AuthUser, id: number, dto: ReviewFriendDto) {
    return this.prisma.$transaction(async (tx) => {
      const request = await tx.friendship.findUnique({ where: { id } });
      if (!request) throw new NotFoundException("好友申请不存在");
      if (request.recipientId !== user.sub) throw new ForbiddenException("只能处理发给自己的申请");
      const result = await tx.friendship.updateMany({ where: { id, status: "PENDING" }, data: { status: dto.status } });
      if (!result.count) throw new ConflictException("该好友申请已处理");
      await tx.notification.create({
        data: { userId: request.requesterId, kind: "FRIEND_REVIEW", message: dto.status === "APPROVED" ? "你的好友申请已通过" : "你的好友申请已被拒绝",
          data: { friendshipId: id, status: dto.status } },
      });
      return tx.friendship.findUniqueOrThrow({ where: { id } });
    });
  }

  async remove(user: AuthUser, id: number) {
    const result = await this.prisma.friendship.updateMany({
      where: { id, OR: [{ requesterId: user.sub }, { recipientId: user.sub }], status: { in: ["PENDING", "APPROVED"] } },
      data: { status: "REMOVED" },
    });
    if (!result.count) throw new NotFoundException("好友关系不存在");
    return null;
  }

  async notifications(user: AuthUser, query: PaginationQueryDto) {
    const { page, pageSize, skip } = pagination(query);
    const where = { userId: user.sub };
    const [items, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { id: "desc" }, skip, take: pageSize }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    const references = items.map((item) => {
      const data = item.data as { postId?: number; commentId?: number; targetType?: string; targetId?: number } | null;
      return {
        postId: data?.postId ?? (data?.targetType === "POST" ? data.targetId : undefined),
        commentId: data?.commentId ?? (data?.targetType === "COMMENT" ? data.targetId : undefined),
      };
    });
    const ids = (key: "postId" | "commentId") => [...new Set(references.flatMap((item) => item[key] ?? []))];
    const [posts, comments] = await Promise.all([
      this.prisma.post.findMany({
        where: { id: { in: ids("postId") }, OR: [{ status: "PUBLISHED" }, { authorId: user.sub, status: { not: "DELETED" } }] },
        select: { id: true },
      }),
      this.prisma.comment.findMany({
        where: { id: { in: ids("commentId") }, OR: [
          { authorId: user.sub, status: { not: "DELETED" } },
          { status: "PUBLISHED", post: { status: "PUBLISHED" }, OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }] },
        ] },
        select: { id: true },
      }),
    ]);
    const postIds = new Set(posts.map(({ id }) => id));
    const commentIds = new Set(comments.map(({ id }) => id));
    return {
      items: items.map((item, index) => {
        const { postId, commentId } = references[index];
        if (postId === undefined && commentId === undefined) return item;
        return { ...item, targetAvailable: (postId === undefined || postIds.has(postId)) && (commentId === undefined || commentIds.has(commentId)) };
      }),
      total, page, pageSize, unread,
    };
  }

  async read(user: AuthUser, id?: number) {
    const updated = await this.prisma.notification.updateMany({ where: { id, userId: user.sub, readAt: null }, data: { readAt: new Date() } });
    if (id !== undefined && !updated.count && !(await this.prisma.notification.count({ where: { id, userId: user.sub } }))) {
      throw new NotFoundException("通知不存在");
    }
    return { updated: updated.count };
  }
}

@Controller()
@UseGuards(JwtAuthGuard)
export class SocialController {
  constructor(private readonly social: SocialService) {}

  @Get("friends")
  friends(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.social.friends(user, query);
  }

  @Get("friends/requests")
  requests(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.social.friends(user, query, true);
  }

  @Post("friends/requests")
  request(@CurrentUser() user: AuthUser, @Body() dto: FriendDto) {
    return this.social.request(user, dto.userId);
  }

  @Post("friends/requests/:id/review")
  review(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ReviewFriendDto) {
    return this.social.review(user, id, dto);
  }

  @Delete("friends/:id")
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.social.remove(user, id);
  }

  @Get("notifications")
  notifications(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.social.notifications(user, query);
  }

  @Patch("notifications/read-all")
  readAll(@CurrentUser() user: AuthUser) {
    return this.social.read(user);
  }

  @Patch("notifications/:id/read")
  read(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.social.read(user, id);
  }
}
