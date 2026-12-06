import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { CommunityStatus } from "@perfectly/contracts";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../../modules/auth/current-user.decorator";

interface PostingCommunity {
  id: number;
  ownerId: number;
  memberPostingOnly: boolean;
  status: CommunityStatus;
}

@Injectable()
export class PermissionService {
  constructor(private readonly prisma: PrismaService) {}

  assertPlatformAdmin(user: AuthUser) {
    if (user.role !== "ADMIN") throw new ForbiddenException("只有平台管理员可以执行此操作");
  }

  async managementScope(user: AuthUser, communityId?: number) {
    if (communityId !== undefined) {
      await this.assertCanManageCommunity(user, communityId);
      return communityId;
    }
    if (user.role === "ADMIN") return undefined;
    const communities = await this.prisma.community.findMany({
      where: {
        OR: [
          { ownerId: user.sub },
          { members: { some: { userId: user.sub, role: "ADMIN", status: "APPROVED" } } },
        ],
      },
      select: { id: true },
    });
    if (!communities.length) throw new ForbiddenException("没有可管理的社区");
    return { in: communities.map(({ id }) => id) };
  }

  async assertCanAccessSharedFiles(user: AuthUser, communityId: number) {
    const community = await this.prisma.community.findUnique({ where: { id: communityId } });
    if (!community) throw new NotFoundException("社区不存在");
    if (user.role === "ADMIN" || community.ownerId === user.sub) return;
    const membership = await this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: user.sub } },
      select: { status: true },
    });
    if (membership?.status !== "APPROVED") throw new ForbiddenException("此操作仅对已加入的社区成员开放");
  }

  async assertCanPost(user: AuthUser, community: PostingCommunity, tx: Prisma.TransactionClient = this.prisma) {
    if (community.status !== "NORMAL") throw new ForbiddenException("社区当前不可发布内容");
    if (user.role === "ADMIN" || community.ownerId === user.sub) return;
    const membership = await tx.communityMember.findUnique({
      where: { communityId_userId: { communityId: community.id, userId: user.sub } },
      select: { status: true, postingRestricted: true },
    });
    if (membership?.postingRestricted) throw new ForbiddenException("你在该社区的发帖权限已受限");
    if (community.memberPostingOnly && membership?.status !== "APPROVED") {
      throw new ForbiddenException("加入社区后才能发布帖子");
    }
  }

  async canManageCommunity(user: AuthUser, communityId: number) {
    if (user.role === "ADMIN") return true;

    const community = await this.prisma.community.findUnique({
      where: { id: communityId },
      select: { ownerId: true },
    });
    if (community?.ownerId === user.sub) return true;

    const membership = await this.prisma.communityMember.findUnique({
      where: {
        communityId_userId: { communityId, userId: user.sub },
      },
      select: { role: true, status: true },
    });
    return membership?.status === "APPROVED" && membership.role === "ADMIN";
  }

  async assertCanManageCommunity(user: AuthUser, communityId: number) {
    if (!(await this.canManageCommunity(user, communityId))) {
      throw new ForbiddenException("只有社区管理员可以执行此操作");
    }
  }
}
