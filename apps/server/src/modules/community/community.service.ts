import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {

  CommunitySummary,
  CommunityViewerState,
  JoinCommunityResult,
} from "@perfectly/contracts";
import { postingCapability } from "../../common/permissions/posting-capability";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { activePostingRules } from "./posting-rules";
import { lockCommunity } from "./community-management.service";
import { JoinCommunityDto } from "./dto/join-community.dto";
import { ListCommunitiesDto } from "./dto/list-communities.dto";

const communitySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  ownerId: true,
  joinApprovalRequired: true,
  memberPostingOnly: true,
  status: true,
  createdAt: true,
  _count: {
    select: {
      members: { where: { status: "APPROVED" as const } },
      posts: { where: { status: "PUBLISHED" as const } },
    },
  },
} as const;

const viewerMembershipSelect = { id: true, role: true, status: true, postingRestricted: true } as const;

type CommunityRow = {
  id: number;
  name: string;
  slug: string;
  description: string;
  ownerId: number;
  joinApprovalRequired: boolean;
  memberPostingOnly: boolean;
  status: "NORMAL" | "FROZEN" | "ARCHIVED";
  createdAt: Date;
  _count: { members: number; posts: number };
};

function toSummary(community: CommunityRow): CommunitySummary {
  return {
    id: community.id,
    name: community.name,
    slug: community.slug,
    description: community.description,
    ownerId: community.ownerId,
    joinApprovalRequired: community.joinApprovalRequired,
    memberPostingOnly: community.memberPostingOnly,
    status: community.status,
    memberCount: community._count.members,
    postCount: community._count.posts,
    createdAt: community.createdAt.toISOString(),
  };
}

@Injectable()
export class CommunityService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListCommunitiesDto) {
    const page = query.page ?? 1;
    const pageSize = Math.min(query.pageSize ?? 20, 100);
    const keyword = query.keyword?.trim();
    const where = {
      ...(keyword ? { OR: [{ name: { contains: keyword } }, { description: { contains: keyword } }] } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.community.findMany({
        where,
        orderBy: { id: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: communitySelect,
      }),
      this.prisma.community.count({ where }),
    ]);

    return {
      items: items.map((item) => toSummary(item)),
      total,
      page,
      pageSize,
    };
  }

  async get(id: number) {
    const community = await this.prisma.community.findFirst({
      where: { id },
      select: {
        ...communitySelect,
        sections: {
          where: { status: "NORMAL" },
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: {
            id: true,
            communityId: true,
            name: true,
            sortOrder: true,
            description: true,
            postingRules: true,
          },
        },
      },
    });
    if (!community) {
      throw new NotFoundException("社区不存在或已停用");
    }

    return {
      ...toSummary(community),
      sections: community.sections.map(({ postingRules, ...section }) => ({ ...section, postingRules: activePostingRules(postingRules) })),
    };
  }

  async getViewerState(
    communityId: number,
    user: AuthUser,
  ): Promise<CommunityViewerState> {
    const userId = user.sub;
    const [community, membership, joinRequest] = await this.prisma.$transaction([
      this.prisma.community.findUnique({ where: { id: communityId },
        select: { id: true, ownerId: true, memberPostingOnly: true, status: true } }),
      this.prisma.communityMember.findUnique({
        where: { communityId_userId: { communityId, userId } },
        select: viewerMembershipSelect,
      }),
      this.prisma.communityJoinRequest.findFirst({
        where: { communityId, userId, status: "PENDING" },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, createdAt: true },
      }),
    ]);

    if (!community) throw new NotFoundException("社区不存在");
    return {
      membership,
      posting: postingCapability(user, community, membership),
      joinRequest: joinRequest
        ? {
            id: joinRequest.id,
            status: joinRequest.status,
            createdAt: joinRequest.createdAt.toISOString(),
          }
        : null,
    };
  }

  async join(
    communityId: number,
    user: AuthUser,
    dto: JoinCommunityDto,
  ): Promise<JoinCommunityResult> {
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const community = await tx.community.findUniqueOrThrow({ where: { id: communityId } });
      if (community.status !== "NORMAL") throw new BadRequestException("社区当前不接受加入申请");
      const userId = user.sub;
      const where = { communityId_userId: { communityId, userId } };
      const select = viewerMembershipSelect;
      const existing = await tx.communityMember.findUnique({ where, select });
      if (existing?.status === "APPROVED") return { membership: existing, posting: postingCapability(user, community, existing), joinRequest: null };

      const approved = user.role === "ADMIN" || community.ownerId === userId || !community.joinApprovalRequired;
      const status = approved ? "APPROVED" : "PENDING";
      const role = community.ownerId === userId ? "ADMIN" : "MEMBER";
      const joinedAt = approved ? new Date() : null;
      const membership = await tx.communityMember.upsert({
        where, create: { communityId, userId, role, status, joinedAt },
        update: { role, status, joinedAt }, select,
      });
      const pending = { communityId, userId, status: "PENDING" as const };
      if (approved) {
        await tx.communityJoinRequest.updateMany({ where: pending, data: { status: "CANCELLED" } });
        return { membership, posting: postingCapability(user, community, membership), joinRequest: null };
      }
      const request = await tx.communityJoinRequest.findFirst({ where: pending, orderBy: { id: "desc" } })
        ?? await tx.communityJoinRequest.create({ data: { ...pending, reason: dto.reason?.trim() || null } });
      return {
        membership,
        posting: postingCapability(user, community, membership),
        joinRequest: { id: request.id, status: request.status, createdAt: request.createdAt.toISOString() },
      };
    });
  }

  async leave(communityId: number, user: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const community = await tx.community.findUniqueOrThrow({ where: { id: communityId } });
      if (community.ownerId === user.sub) throw new BadRequestException("社区所有者不能退出");
      await tx.communityMember.updateMany({
        where: { communityId, userId: user.sub, status: { in: ["APPROVED", "PENDING"] } },
        data: { status: "LEFT", role: "MEMBER" },
      });
      await tx.communityJoinRequest.updateMany({
        where: { communityId, userId: user.sub, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      return null;
    });
  }
}
