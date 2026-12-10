import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from "class-validator";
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

class FriendPageDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(["incoming", "outgoing"])
  direction?: "incoming" | "outgoing";
}

class ProfileLookupDto {
  @IsString()
  @MaxLength(32)
  username: string;
}

const profile = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const participants = { requester: { select: profile }, recipient: { select: profile } } as const;

@Injectable()
export class SocialService {
  constructor(private readonly prisma: PrismaService) {}

  async friends(user: AuthUser, query: FriendPageDto, requests = false) {
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.FriendshipWhereInput = {
      status: requests ? "PENDING" : "APPROVED",
      ...(requests && query.direction === "incoming" ? { recipientId: user.sub }
        : requests && query.direction === "outgoing" ? { requesterId: user.sub }
        : { OR: [{ requesterId: user.sub }, { recipientId: user.sub }] }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.friendship.findMany({ where, include: participants, orderBy: { id: "desc" }, skip, take: pageSize }),
      this.prisma.friendship.count({ where }),
    ]);
    return { items, total, page, pageSize, viewerId: user.sub };
  }

  async publicProfile(user: AuthUser, identity: { id: number } | { username: string }) {
    const profileUser = await this.prisma.user.findFirst({
      where: { ...identity, status: "ACTIVE" }, select: profile,
    });
    if (!profileUser) throw new NotFoundException("用户不存在或不可用");
    const pair = { lowerUserId: Math.min(user.sub, profileUser.id), upperUserId: Math.max(user.sub, profileUser.id) };
    const relationship = user.sub === profileUser.id ? null : await this.prisma.friendship.findUnique({
      where: { lowerUserId_upperUserId: pair }, include: participants,
    });
    return { user: profileUser, viewerId: user.sub, isSelf: user.sub === profileUser.id, relationship };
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
        const current = await tx.friendship.findUnique({ where, include: participants });
        if (current?.status === "APPROVED" || current?.status === "PENDING") return current;
        const data = { requesterId: user.sub, recipientId: userId, status: "PENDING" };
        const friendship = current
          ? await tx.friendship.update({ where: { id: current.id, status: current.status }, data, include: participants })
          : await tx.friendship.create({ data: { ...data, lowerUserId, upperUserId }, include: participants });
        await tx.notification.create({
          data: { userId, kind: "FRIEND_REQUEST", message: "你收到一条好友申请", data: { friendshipId: friendship.id, requesterId: user.sub } },
        });
        return friendship;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002", "P2025"].includes(error.code)) {
        const saved = await this.prisma.friendship.findUnique({ where, include: participants });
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
          data: { friendshipId: id, status: dto.status, recipientId: user.sub } },
      });
      return tx.friendship.findUniqueOrThrow({ where: { id }, include: participants });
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

  async notifications(user: AuthUser, query: PaginationQueryDto, id?: number) {
    const { page, pageSize, skip } = pagination(query);
    const where = { userId: user.sub, id };
    const [items, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { id: "desc" }, skip, take: pageSize }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId: user.sub, readAt: null } }),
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
        select: { id: true, status: true, authorId: true },
      }),
      this.prisma.comment.findMany({
        where: { id: { in: ids("commentId") }, OR: [
          { authorId: user.sub, status: { not: "DELETED" } },
          { status: "PUBLISHED", post: { status: "PUBLISHED" }, OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }] },
        ] },
        select: { id: true, authorId: true },
      }),
    ]);
    const postMap = new Map(posts.map((post) => [post.id, post]));
    const commentMap = new Map(comments.map((comment) => [comment.id, comment]));
    return {
      items: items.map((item, index) => {
        const { postId, commentId } = references[index];
        const data = item.data as { requesterId?: number; recipientId?: number; communityId?: number; targetType?: string } | null;
        const post = postId === undefined ? undefined : postMap.get(postId);
        const comment = commentId === undefined ? undefined : commentMap.get(commentId);
        const hasReference = postId !== undefined || commentId !== undefined;
        const available = (postId === undefined || post !== undefined) && (commentId === undefined || comment !== undefined);
        const moderation = item.kind === "MODERATION_REVIEW" || item.kind === "MODERATION_PENDING";
        let target: object | null = null;
        if (available && post) {
          if (post.status === "PUBLISHED") target = { type: "POST", postId, commentId };
          else if (post.authorId === user.sub) target = { type: "OWN_POST", postId };
        } else if (available && comment?.authorId === user.sub && moderation) {
          target = { type: "OWN_COMMENT", commentId };
        } else if (item.kind === "FRIEND_REQUEST" && data?.requesterId) {
          target = { type: "USER", userId: data.requesterId };
        } else if (item.kind === "FRIEND_REVIEW" && data?.recipientId) {
          target = { type: "USER", userId: data.recipientId };
        } else if (item.kind === "JOIN_REVIEW" && data?.communityId) {
          target = { type: "COMMUNITY", communityId: data.communityId };
        }
        return { ...item, target, ...(hasReference ? { targetAvailable: available } : {}) };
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

  @Get("social/profiles/lookup")
  lookup(@CurrentUser() user: AuthUser, @Query() query: ProfileLookupDto) {
    return this.social.publicProfile(user, { username: query.username.trim() });
  }

  @Get("social/profiles/:id")
  profile(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.social.publicProfile(user, { id });
  }

  @Get("friends")
  friends(@CurrentUser() user: AuthUser, @Query() query: FriendPageDto) {
    return this.social.friends(user, query);
  }

  @Get("friends/requests")
  requests(@CurrentUser() user: AuthUser, @Query() query: FriendPageDto) {
    return this.social.friends(user, query, true);
  }

  @Post("friends/requests")
  request(@CurrentUser() user: AuthUser, @Body() dto: FriendDto) {
    return this.social.request(user, dto.userId).then((row) => ({ ...row, viewerId: user.sub }));
  }

  @Post("friends/requests/:id/review")
  review(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number, @Body() dto: ReviewFriendDto) {
    return this.social.review(user, id, dto).then((row) => ({ ...row, viewerId: user.sub }));
  }

  @Delete("friends/:id")
  remove(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    return this.social.remove(user, id);
  }

  @Get("notifications")
  notifications(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.social.notifications(user, query);
  }

  @Get("notifications/:id")
  async notification(@CurrentUser() user: AuthUser, @Param("id", ParseIntPipe) id: number) {
    const page = await this.social.notifications(user, { page: 1, pageSize: 1 }, id);
    if (!page.items[0]) throw new NotFoundException("通知不存在");
    return { notification: page.items[0], unread: page.unread };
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
