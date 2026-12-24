import { HookService } from "../hooks/hook.service";
import { clearMemberFields, readMemberFields } from "../customization/hook-fields";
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
import { PermissionService } from "../../common/permissions/permission.service";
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
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService, private readonly hooks: HookService) {}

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
        select: { ...communitySelect, _count: false },
      }),
      this.prisma.community.count({ where }),
    ]);

    return {
      items: items.map((item) => toSummary({ ...item, _count: { posts: 0, members: 0 } })),
      total,
      page,
      pageSize,
    };
  }

  async get(id: number, user?: AuthUser) {
    const canRead = await this.permissions.canReadCommunity(user, id);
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
      ...toSummary(canRead ? community : { ...community, _count: { members: 0, posts: 0 } }),
      canReadContent: canRead,
      sections: canRead ? community.sections.map(({ postingRules, ...section }) => ({ ...section, postingRules: activePostingRules(postingRules) })) : [],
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
        where: { communityId, userId, status: { in: ["PENDING", "REJECTED"] } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, status: true, createdAt: true, reviewedAt: true, reviewReason: true },
      }),
    ]);

    if (!community) throw new NotFoundException("社区不存在");
    return {
      membership,
      posting: postingCapability(user, community, membership),
      leave: membership?.status === "APPROVED" ? { allowed: community.ownerId !== userId } : undefined,
      joinRequest: joinRequest && (membership?.status === "PENDING" || membership?.status === "REJECTED")
        ? {
            id: joinRequest.id,
            status: joinRequest.status,
            createdAt: joinRequest.createdAt.toISOString(),
            ...(joinRequest.reviewedAt && { resolution: { reason: joinRequest.reviewReason, reviewedAt: joinRequest.reviewedAt.toISOString() } }),
          }
        : null,
    };
  }

  async join(
    communityId: number,
    user: AuthUser,
    dto: JoinCommunityDto,
  ): Promise<JoinCommunityResult> {
    let joined = false;
    const result = await this.prisma.$transaction<JoinCommunityResult>(async (tx) => {
      await lockCommunity(tx, communityId);
      const community = await tx.community.findUniqueOrThrow({ where: { id: communityId } });
      if (community.status !== "NORMAL") throw new BadRequestException("社区当前不接受加入申请");
      const userId = user.sub;
      const where = { communityId_userId: { communityId, userId } };
      const select = viewerMembershipSelect;
      const existing = await tx.communityMember.findUnique({ where, select });
      if (existing?.status === "APPROVED") return { membership: existing, posting: postingCapability(user, community, existing), joinRequest: null };

      const pending = { communityId, userId, status: "PENDING" as const };
      const previousRequest = await tx.communityJoinRequest.findFirst({ where: pending, orderBy: { id: "desc" } });
      if (existing?.status === "PENDING" && previousRequest) return {
        membership: existing, posting: { allowed: false, reason: "加入社区后才能发布帖子" },
        joinRequest: { id: previousRequest.id, status: previousRequest.status, createdAt: previousRequest.createdAt.toISOString() },
      };

      const approved = !community.joinApprovalRequired;
      const status = approved ? "APPROVED" : "PENDING";
      const role = community.ownerId === userId ? "ADMIN" : "MEMBER";
      const joinedAt = approved ? new Date() : null;
      const membership = await tx.communityMember.upsert({
        where, create: { communityId, userId, role, status, joinedAt },
        update: { role, status, joinedAt }, select,
      });
      if (approved) {
        joined = true;
        await tx.communityJoinRequest.updateMany({ where: pending, data: { status: "CANCELLED" } });
        return { membership, posting: postingCapability(user, community, membership), joinRequest: null };
      }
      const request = previousRequest
        ?? await tx.communityJoinRequest.create({ data: { ...pending, reason: dto.reason?.trim() || null } });
      return {
        membership,
        posting: { allowed: false, reason: "加入社区后才能发布帖子" },
        joinRequest: { id: request.id, status: request.status, createdAt: request.createdAt.toISOString() },
      };
    });
    if (joined) await this.hooks.dispatch(communityId, "AFTER_MEMBER_JOIN", { actor: user });
    return result;
  }

  async leave(communityId: number, user: AuthUser) {
    const snapshot = await this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const community = await tx.community.findUniqueOrThrow({ where: { id: communityId } });
      if (community.ownerId === user.sub) throw new BadRequestException("社区所有者不能退出");
      const member = await tx.communityMember.count({ where: { communityId, userId: user.sub, status: "APPROVED" } });
      const before = member ? await readMemberFields(tx, communityId, user.sub) : undefined;
      if (before) await clearMemberFields(tx, communityId, user.sub);
      await tx.communityMember.updateMany({
        where: { communityId, userId: user.sub, status: { in: ["APPROVED", "PENDING"] } },
        data: { status: "LEFT", role: "MEMBER" },
      });
      await tx.communityJoinRequest.updateMany({
        where: { communityId, userId: user.sub, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      return before;
    }, { isolationLevel: "ReadCommitted" });
    if (snapshot) await this.hooks.dispatch(communityId, "AFTER_MEMBER_LEAVE", { actor: user, snapshot });
    return null;
  }
}
