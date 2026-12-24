import { HookService } from "../hooks/hook.service";
import { clearMemberFields, readMemberFields } from "../customization/hook-fields";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import type { SearchQueryDto } from "../../common/dto/search-query.dto";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { PrismaService } from "../../prisma/prisma.service";
import { activePostingRules, postRequiredFields } from "./posting-rules";
import { defaultChannelGroups } from "../channel/default-channels";
import { DRIVE_ROOT } from "../file/drive-storage";
import type { AuthUser } from "../auth/current-user.decorator";
import type { CreateCommunityDto, JoinRequestsDto, ListManagedCommunitiesDto, MemberDto, ReviewJoinDto, SectionDto, UpdateCommunityDto } from "./dto/manage-community.dto";

const userSummary = { id: true, username: true, displayName: true, avatarUrl: true } as const;

import { lockCommunity } from "./lock-community";
export { lockCommunity };

@Injectable()
export class CommunityManagementService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService, private readonly hooks: HookService) {}

  async manageable(user: AuthUser, query: ListManagedCommunitiesDto) {
    const { page, pageSize, skip } = pagination(query);
    const keyword = query.keyword?.trim();
    const where: Prisma.CommunityWhereInput = {
      status: query.status,
      AND: [
        ...(user.role === "ADMIN" ? [] : [{ OR: [
          { ownerId: user.sub },
          { members: { some: { userId: user.sub, role: "ADMIN" as const, status: "APPROVED" as const } } },
        ] }]),
        ...(keyword ? [{ OR: [{ name: { contains: keyword } }, { slug: { contains: keyword } }] }] : []),
      ],
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.community.findMany({ where, skip, take: pageSize, orderBy: { id: "asc" }, include: {
        _count: { select: { members: { where: { status: "APPROVED" } }, posts: { where: { status: "PUBLISHED" } } } },
      } }),
      this.prisma.community.count({ where }),
    ]);
    return { items: items.map(({ _count, ...community }) => ({ ...community, memberCount: _count.members, postCount: _count.posts })), total, page, pageSize };
  }

  async managedDetail(user: AuthUser, id: number) {
    await this.permissions.assertCanManageCommunity(user, id);
    const row = await this.prisma.community.findUnique({
      where: { id }, include: {
        sections: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] },
        owner: { select: { ...userSummary, status: true } },
        members: { where: { role: "ADMIN", status: "APPROVED" }, select: { user: { select: { ...userSummary, status: true } } } },
        _count: { select: { members: { where: { status: "APPROVED" } }, posts: { where: { status: "PUBLISHED" } } } },
      },
    });
    if (!row) throw new NotFoundException("社区不存在");
    const { _count, members, owner, ...community } = row;
    const administrators = [
      { ...owner, owner: true },
      ...members.filter(({ user }) => user.id !== owner.id).map(({ user }) => ({ ...user, owner: false })),
    ];
    return { ...community, memberCount: _count.members, postCount: _count.posts, administrators };
  }

  async records(user: AuthUser, query: PaginationQueryDto, communityId?: number) {
    if (communityId === undefined) this.permissions.assertPlatformAdmin(user);
    else await this.permissions.assertCanManageCommunity(user, communityId);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, skip, take: pageSize, orderBy: { id: "desc" } }),
      this.prisma.auditLog.count({ where }),
    ]);
    const actors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map(({ actorId }) => actorId))] } },
      select: { id: true, displayName: true },
    });
    const byId = new Map(actors.map((actor) => [actor.id, actor]));
    return { items: rows.map((row) => ({
      id: row.id, action: row.action, target: recordTarget(row),
      actor: byId.get(row.actorId) ?? { id: row.actorId, displayName: "用户 #" + row.actorId },
      reason: row.details && typeof row.details === "object" && "reason" in row.details && typeof row.details.reason === "string" ? row.details.reason : null,
      createdAt: row.createdAt,
    })), page, pageSize, total };
  }

  async create(user: AuthUser, dto: CreateCommunityDto) {
    this.permissions.assertPlatformAdmin(user);
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException("社区名称不能为空");
    const { reason: _reason, ...fields } = dto;
    const ownerId = dto.ownerId ?? user.sub;
    const owner = await this.prisma.user.findFirst({ where: { id: ownerId, status: "ACTIVE" } });
    if (!owner) throw new BadRequestException("社区所有者不存在或不可用");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const community = await tx.community.create({
          data: {
            ...fields, name, ownerId, description: dto.description?.trim() ?? "",
            sections: { create: { name: "综合讨论" } },
            channelGroups: { create: defaultChannelGroups },
            driveEntries: { create: DRIVE_ROOT },
            members: { create: { userId: ownerId, role: "ADMIN", status: "APPROVED", joinedAt: new Date() } },
          },
          include: { sections: true },
        });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId: community.id, action: "CREATE_COMMUNITY" } });
        return community;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("社区标识已被使用");
      }
      throw error;
    }
  }

  async update(user: AuthUser, id: number, dto: UpdateCommunityDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    if (dto.name !== undefined && !dto.name?.trim()) throw new BadRequestException("社区名称不能为空");
    const { reason, ...fields } = dto;
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, id);
      const community = await tx.community.update({
        where: { id }, data: { ...fields, name: dto.name?.trim(), description: dto.description?.trim() },
      });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: id, action: "UPDATE_COMMUNITY", details: { ...fields, reason: reason?.trim() ?? null } } });
      return community;
    });
  }

  async sections(id: number, user?: AuthUser) {
    if (user) await this.permissions.assertCanManageCommunity(user, id);
    const community = await this.prisma.community.findUnique({ where: { id }, select: { id: true } });
    if (!community) throw new NotFoundException("社区不存在");
    return this.prisma.section.findMany({
      where: { communityId: id, status: user ? undefined : "NORMAL" },
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });
  }

  async saveSection(user: AuthUser, dto: SectionDto, input: { communityId: number } | { sectionId: number }) {
    const sectionId = "sectionId" in input ? input.sectionId : undefined;
    const section = sectionId === undefined ? null : await this.prisma.section.findUnique({ where: { id: sectionId } });
    if (sectionId !== undefined && !section) throw new NotFoundException("分区不存在");
    const communityId = section?.communityId ?? ("communityId" in input ? input.communityId : 0);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const name = dto.name?.trim();
    if ((!section || dto.name !== undefined) && !name) throw new BadRequestException("分区名称不能为空");
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const latest = section ? await tx.section.findUniqueOrThrow({ where: { id: section.id } }) : null;
      let postingRules: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
      if (dto.postingRules === null) postingRules = Prisma.DbNull;
      if (dto.postingRules) {
        const { allowedTypes, effectiveAt, guidelines, reviewRequired } = dto.postingRules;
        const previous = activePostingRules(latest?.postingRules ?? null);
        postingRules = {
          allowedTypes: [...new Set(allowedTypes ?? ["NORMAL"])],
          requiredFields: postRequiredFields,
          guidelines: [...new Set((guidelines ?? []).map((item) => item.trim()).filter(Boolean))],
          reviewRequired: reviewRequired ?? false,
          effectiveAt: effectiveAt ?? null,
          ...(effectiveAt && Date.parse(effectiveAt) > Date.now() ? { previous } : {}),
        };
      }
      let sortOrder = dto.sortOrder;
      if (!section && sortOrder === undefined) {
        const { _max } = await tx.section.aggregate({ where: { communityId }, _max: { sortOrder: true } });
        sortOrder = (_max.sortOrder ?? -1) + 1;
      }
      const data = { name, description: dto.description?.trim(), sortOrder, status: dto.status, postingRules };
      const result = section
        ? await tx.section.update({ where: { id: section.id }, data })
        : await tx.section.create({ data: { ...data, name: name!, communityId } });
      await tx.auditLog.create({
        data: { actorId: user.sub, communityId, action: section ? "UPDATE_SECTION" : "CREATE_SECTION", targetId: result.id, details: { name: result.name } },
      });
      return result;
    });
  }

  async reorderSections(user: AuthUser, communityId: number, sectionIds: number[]) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const current = await tx.section.findMany({ where: { communityId } });
      const sections = new Map(current.map(section => [section.id, section]));
      if (sectionIds.length !== sections.size || sectionIds.some(id => !sections.has(id))) {
        throw new ConflictException("分区列表已变化，请刷新后重新排序");
      }
      const ordered = sectionIds.map(id => sections.get(id)!);
      if (ordered.every((section, index) => section.sortOrder === index)) return ordered;

      for (const [sortOrder, section] of ordered.entries()) {
        if (section.sortOrder !== sortOrder) {
          await tx.section.update({ where: { id: section.id }, data: { sortOrder } });
        }
      }
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "REORDER_SECTIONS", details: { sectionIds } } });
      return ordered.map((section, sortOrder) => ({ ...section, sortOrder }));
    });
  }

  async joinRequests(user: AuthUser, id: number, query: JoinRequestsDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId: id, status: query.status === "ALL" ? undefined : query.status ?? "PENDING" as const };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.communityJoinRequest.findMany({
        where, skip, take: pageSize, orderBy: { id: "desc" }, include: { user: { select: userSummary } },
      }),
      this.prisma.communityJoinRequest.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async review(user: AuthUser, id: number, requestId: number, dto: ReviewJoinDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    const { result, joined } = await this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, id);
      const request = await tx.communityJoinRequest.findFirst({ where: { id: requestId, communityId: id } });
      if (!request) throw new NotFoundException("加入申请不存在");
      if (request.status !== "PENDING") throw new ConflictException("该申请已处理");
      const joinedAt = dto.status === "APPROVED" ? new Date() : null;
      const joined = Boolean(joinedAt) && !await tx.communityMember.count({ where: { communityId: id, userId: request.userId, status: "APPROVED" } });
      await tx.communityMember.upsert({
        where: { communityId_userId: { communityId: id, userId: request.userId } },
        create: { communityId: id, userId: request.userId, status: dto.status, joinedAt },
        update: { status: dto.status, role: "MEMBER", joinedAt },
      });
      const result = await tx.communityJoinRequest.update({
        where: { id: requestId },
        data: { status: dto.status, reviewerId: user.sub, reviewedAt: new Date(), reviewReason: dto.reason?.trim() },
      });
      await tx.communityJoinRequest.updateMany({
        where: { communityId: id, userId: request.userId, id: { not: requestId }, status: "PENDING" },
        data: { status: "CANCELLED" },
      });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: id, targetId: request.userId, action: "REVIEW_JOIN_REQUEST", details: { status: dto.status, reason: dto.reason?.trim() ?? null } } });
      await tx.notification.create({
        data: {
          userId: request.userId, kind: "JOIN_REVIEW",
          message: dto.status === "APPROVED" ? "你的加入申请已通过" : "你的加入申请已被拒绝",
          data: { communityId: id, requestId, status: dto.status, reason: dto.reason?.trim() ?? null },
        },
      });
      return { result, joined };
    });
    if (joined) await this.hooks.dispatch(id, "AFTER_MEMBER_JOIN", { actor: { sub: result.userId }, source: "ADMIN" });
    return result;
  }

  async members(user: AuthUser | undefined, id: number, query: SearchQueryDto) {
    if (user) await this.permissions.assertCanManageCommunity(user, id);
    const { page, pageSize, skip } = pagination(query);
    const keyword = user ? query.keyword?.trim() : undefined;
    const where: Prisma.CommunityMemberWhereInput = { communityId: id, status: "APPROVED",
      user: keyword ? { OR: [{ username: { contains: keyword } }, { displayName: { contains: keyword } }] } : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.communityMember.findMany({
        where, skip, take: pageSize, orderBy: { id: "asc" }, include: { user: { select: userSummary } },
      }),
      this.prisma.communityMember.count({ where }),
    ]);
    const community = user ? await this.prisma.community.findUnique({ where: { id }, select: { ownerId: true } }) : null;
    return {
      items: user ? items.map((member) => ({ ...member,
        manageable: member.user.id !== community?.ownerId && (user.role === "ADMIN" || member.role !== "ADMIN"),
      })) : items.map(({ user, role, joinedAt }) => ({ user, role, joinedAt })),
      total, page, pageSize,
    };
  }

  async updateMember(user: AuthUser, id: number, userId: number, dto: MemberDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    if (dto.role !== undefined) this.permissions.assertPlatformAdmin(user);
    const { reason, ...data } = dto;
    if (!Object.keys(data).length) throw new BadRequestException("没有需要更新的成员信息");
    const { result, snapshot, joined } = await this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, id);
      const community = await tx.community.findUniqueOrThrow({ where: { id } });
      if (community.ownerId === userId) throw new BadRequestException("不能修改社区所有者的成员权限");
      const member = await tx.communityMember.findUnique({
        where: { communityId_userId: { communityId: id, userId } },
      });
      if (member?.status !== "APPROVED" && !(dto.status === "APPROVED" && user.role === "ADMIN")) {
        throw new NotFoundException("成员不存在或尚未通过审核");
      }
      if (member?.role === "ADMIN" && user.role !== "ADMIN") {
        throw new BadRequestException("只有平台管理员可以修改管理员的成员权限");
      }
      const snapshot = dto.status === "LEFT" && member?.status === "APPROVED" ? await readMemberFields(tx, id, userId) : undefined;
      if (snapshot) await clearMemberFields(tx, id, userId);
      const result = await tx.communityMember.upsert({
        where: { communityId_userId: { communityId: id, userId } },
        create: { communityId: id, userId, ...data, joinedAt: new Date() },
        update: { ...data, ...(dto.status === "LEFT" ? { role: "MEMBER" } : {}) },
        include: { user: { select: userSummary } },
      });
      if (dto.status === "APPROVED") {
        await tx.communityJoinRequest.updateMany({
          where: { communityId: id, userId, status: "PENDING" },
          data: { status: "APPROVED", reviewerId: user.sub, reviewedAt: new Date(), reviewReason: reason },
        });
      }
      await tx.auditLog.create({
        data: { actorId: user.sub, communityId: id, targetId: userId, action: "UPDATE_MEMBER", details: { ...data, reason: reason ?? null } },
      });
      return { result, snapshot, joined: member?.status !== "APPROVED" && result.status === "APPROVED" };
    }, { isolationLevel: "ReadCommitted" });
    const actor = { sub: userId };
    if (snapshot) await this.hooks.dispatch(id, "AFTER_MEMBER_LEAVE", { actor, snapshot, source: "ADMIN" });
    if (joined) await this.hooks.dispatch(id, "AFTER_MEMBER_JOIN", { actor, source: "ADMIN" });
    return { ...result, manageable: result.status === "APPROVED" && (user.role === "ADMIN" || result.role !== "ADMIN") };
  }
}

function recordTarget({ action, targetId, details }: { action: string; targetId: number | null; details: unknown }) {
  const ref = targetId == null ? "" : "#" + targetId;
  if (details && typeof details === "object") {
    if (action === "UPDATE_MODERATION_POLICY" && "scope" in details) {
      if (details.scope === "CONTENT") return "帖子与评论";
      if (details.scope === "CLOUD") return "社区云盘";
    }
    if (action === "PUBLISH_ANNOUNCEMENT" && "title" in details && typeof details.title === "string")
      return [details.title, ref].filter(Boolean).join(" ");
    if ((action === "CREATE_SECTION" || action === "UPDATE_SECTION") && "name" in details && typeof details.name === "string")
      return [details.name, ref].filter(Boolean).join(" ");
    if (action === "REORDER_SECTIONS" && "sectionIds" in details && Array.isArray(details.sectionIds) && details.sectionIds.length)
      return details.sectionIds.map(id => "#" + id).join(" → ");
  }
  return ref || "—";
}
