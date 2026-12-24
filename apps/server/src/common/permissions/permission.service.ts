import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { postingCapability, type PostingCommunity } from "./posting-capability";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../../modules/auth/current-user.decorator";
import { CommunityAccessRequired } from "./community-access-required";

@Injectable()
export class PermissionService {
  constructor(private readonly prisma: PrismaService) {}

  contentScope(user?: Pick<AuthUser, "sub">): Prisma.CommunityWhereInput {
    return user ? { members: { some: { userId: user.sub, status: "APPROVED" } } } : { id: -1 };
  }

  async canReadCommunity(user: AuthUser | undefined, id: number, tx: Prisma.TransactionClient = this.prisma) {
    if (!user) return false;
    return Boolean(await tx.community.count({ where: { AND: [{ id }, this.contentScope(user)] } }));
  }

  async assertCanReadCommunity(user: AuthUser | undefined, id: number, tx?: Prisma.TransactionClient) {
    if (!await this.canReadCommunity(user, id, tx)) throw new CommunityAccessRequired(id);
  }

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
    const membership = community.status === "NORMAL" ? await tx.communityMember.findUnique({
      where: { communityId_userId: { communityId: community.id, userId: user.sub } },
      select: { status: true, postingRestricted: true },
    }) : null;
    const capability = postingCapability(user, community, membership);
    if (!capability.allowed) throw new ForbiddenException(capability.reason);
  }

  async canManageCommunity(user: AuthUser, communityId: number, tx: Prisma.TransactionClient = this.prisma) {
    if (user.role === "ADMIN") return true;

    const community = await tx.community.findUnique({
      where: { id: communityId },
      select: { ownerId: true },
    });
    if (community?.ownerId === user.sub) return true;

    const membership = await tx.communityMember.findUnique({
      where: {
        communityId_userId: { communityId, userId: user.sub },
      },
      select: { role: true, status: true },
    });
    return membership?.status === "APPROVED" && membership.role === "ADMIN";
  }

  async assertCanManageCommunity(user: AuthUser, communityId: number, tx: Prisma.TransactionClient = this.prisma) {
    if (!(await this.canManageCommunity(user, communityId, tx))) {
      throw new ForbiddenException("只有社区管理员可以执行此操作");
    }
  }
}
