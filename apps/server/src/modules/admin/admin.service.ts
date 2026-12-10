import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { dateRange, pagination } from "../../common/query";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { AccountStatusDto, StatisticsQueryDto, UserQueryDto } from "./admin.dto";

const userSelect = { id: true, username: true, displayName: true, avatarUrl: true, role: true, status: true, createdAt: true } as const;
type UserStatus = AccountStatusDto["status"];

function bucket(date: Date) {
  return new Date(+date + 8 * 3600_000).toISOString().slice(0, 10);
}

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  async users(user: AuthUser, query: UserQueryDto) {
    this.permissions.assertPlatformAdmin(user);
    const { page, pageSize, skip } = pagination(query);
    const keyword = query.keyword?.trim();
    const where = {
      status: query.status, createdAt: dateRange(query.from, query.to),
      username: query.username?.trim() ? { contains: query.username.trim() } : undefined,
      displayName: query.displayName?.trim() ? { contains: query.displayName.trim() } : undefined,
      OR: keyword ? [{ username: { contains: keyword } }, { displayName: { contains: keyword } }] : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({ where, skip, take: pageSize, orderBy: { id: "desc" }, select: userSelect }),
      this.prisma.user.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async user(user: AuthUser, id: number) {
    this.permissions.assertPlatformAdmin(user);
    const account = await this.prisma.user.findUnique({ where: { id }, select: userSelect });
    if (!account) throw new NotFoundException("用户不存在");
    return account;
  }

  async status(user: AuthUser, id: number, status: UserStatus, reason: string) {
    this.permissions.assertPlatformAdmin(user);
    if (id === user.sub) throw new BadRequestException("不能修改当前登录管理员的账号状态");
    return this.prisma.$transaction(async (tx) => {
      const admins = await tx.$queryRaw<{ id: number; status: UserStatus }[]>`SELECT id, status FROM user WHERE role = 'ADMIN' ORDER BY id FOR UPDATE`;
      const account = await tx.user.findUnique({ where: { id }, select: userSelect });
      if (!account) throw new NotFoundException("用户不存在");
      if (account.status === status) return account;
      if (account.status === "DELETED") throw new ConflictException("已注销的账号不能恢复");
      if (account.role === "ADMIN" && status !== "ACTIVE" && account.status === "ACTIVE" && admins.filter((entry) => entry.status === "ACTIVE").length <= 1) {
        throw new ConflictException("必须保留至少一名启用的平台管理员");
      }
      const updated = await tx.user.update({ where: { id }, data: { status, failedLogins: 0, loginLockedUntil: null }, select: userSelect });
      if (status !== "ACTIVE") await tx.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.auditLog.create({ data: { actorId: user.sub, action: "UPDATE_ACCOUNT_STATUS", targetId: id, details: { from: account.status, to: status, reason } } });
      return updated;
    });
  }

  async statistics(user: AuthUser, query: StatisticsQueryDto) {
    const scope = await this.permissions.managementScope(user, query.communityId);
    const period = dateRange(query.from, query.to);
    const now = new Date();
    const end = period?.lte ?? now;
    const start = period?.gte ?? new Date(+end - 29 * 86400_000);
    if (start > end || +end - +start > 366 * 86400_000) throw new BadRequestException("统计时间范围最长为 366 天");
    const createdAt = { gte: start, lte: end };
    const postWhere = { communityId: scope, status: "PUBLISHED" as const, createdAt };
    const commentWhere: Prisma.CommentWhereInput = {
      post: { communityId: scope, status: "PUBLISHED" }, status: "PUBLISHED", createdAt,
      OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }],
    };
    const memberWhere = { communityId: scope, status: "APPROVED" as const, user: { status: "ACTIVE" as const } };
    const [people, newRows, posts, comments, logins, communities] = await this.prisma.$transaction([
      scope === undefined
        ? this.prisma.user.count({ where: { status: { not: "DELETED" } } })
        : this.prisma.communityMember.findMany({ where: memberWhere, distinct: ["userId"], select: { userId: true } }),
      scope === undefined
        ? this.prisma.user.findMany({ where: { createdAt }, select: { id: true, createdAt: true } })
        : this.prisma.communityMember.findMany({ where: { ...memberWhere, joinedAt: createdAt }, select: { userId: true, joinedAt: true } }),
      this.prisma.post.findMany({ where: postWhere, select: { sectionId: true, communityId: true, authorId: true, createdAt: true } }),
      this.prisma.comment.findMany({ where: commentWhere, select: { authorId: true, createdAt: true, post: { select: { sectionId: true, communityId: true } } } }),
      this.prisma.authSession.findMany({
        where: { createdAt, ...(scope !== undefined ? { user: { memberships: { some: { communityId: scope, status: "APPROVED" } } } } : {}) },
        select: { userId: true, createdAt: true },
      }),
      this.prisma.community.findMany({ where: { id: scope }, select: { id: true, name: true, sections: { select: { id: true, name: true } } } }),
    ]);
    const days = new Map<string, { newUsers: Set<number>; activeUsers: Set<number>; posts: number; comments: number }>();
    for (let offset = +new Date(bucket(start) + "T00:00:00+08:00"); offset <= +end; offset += 86400_000) {
      days.set(bucket(new Date(offset)), { newUsers: new Set(), activeUsers: new Set(), posts: 0, comments: 0 });
    }
    const newUsers = new Set<number>();
    const activeUsers = new Set<number>();
    for (const row of newRows) {
      const id = "id" in row ? row.id : row.userId;
      const time = "createdAt" in row ? row.createdAt : row.joinedAt;
      if (time) { newUsers.add(id); days.get(bucket(time))?.newUsers.add(id); }
    }
    const bySection = new Map<number, { posts: number; comments: number }>();
    for (const row of posts) {
      activeUsers.add(row.authorId);
      const day = days.get(bucket(row.createdAt))!;
      day.posts++;
      day.activeUsers.add(row.authorId);
      const section = bySection.get(row.sectionId) ?? { posts: 0, comments: 0 };
      section.posts++;
      bySection.set(row.sectionId, section);
    }
    for (const row of comments) {
      activeUsers.add(row.authorId);
      const day = days.get(bucket(row.createdAt))!;
      day.comments++;
      day.activeUsers.add(row.authorId);
      const section = bySection.get(row.post.sectionId) ?? { posts: 0, comments: 0 };
      section.comments++;
      bySection.set(row.post.sectionId, section);
    }
    for (const row of logins) {
      activeUsers.add(row.userId);
      days.get(bucket(row.createdAt))?.activeUsers.add(row.userId);
    }
    return {
      from: start, to: end, timezone: "Asia/Shanghai",
      metricDefinitions: { users: scope === undefined ? "平台未注销账号" : "社区已批准且有效成员", activeUsers: "范围内登录、发帖或评论的去重用户", posts: "当前公开帖子", comments: "当前公开帖子的可见评论" },
      totals: { users: typeof people === "number" ? people : people.length, newUsers: newUsers.size, activeUsers: activeUsers.size, posts: posts.length, comments: comments.length },
      trends: [...days].map(([date, value]) => ({ date, newUsers: value.newUsers.size, activeUsers: value.activeUsers.size, posts: value.posts, comments: value.comments })),
      communities: communities.map((community) => {
        const sections = community.sections.map((section) => ({ ...section, ...(bySection.get(section.id) ?? { posts: 0, comments: 0 }) }));
        return { ...community, sections, posts: sections.reduce((sum, row) => sum + row.posts, 0), comments: sections.reduce((sum, row) => sum + row.comments, 0) };
      }),
    };
  }
}
