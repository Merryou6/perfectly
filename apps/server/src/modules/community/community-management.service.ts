import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { PrismaService } from "../../prisma/prisma.service";
import { activePostingRules } from "./posting-rules";
import type { AuthUser } from "../auth/current-user.decorator";
import type { CreateCommunityDto, JoinRequestsDto, MemberDto, ReviewJoinDto, SectionDto, UpdateCommunityDto } from "./dto/manage-community.dto";

const userSummary = { id: true, username: true, displayName: true, avatarUrl: true } as const;

export async function lockCommunity(tx: Prisma.TransactionClient, id: number) {
  const rows = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM community WHERE id = ${id} FOR UPDATE`;
  if (!rows.length) throw new NotFoundException("社区不存在");
}

@Injectable()
export class CommunityManagementService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  async create(user: AuthUser, dto: CreateCommunityDto) {
    this.permissions.assertPlatformAdmin(user);
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException("社区名称不能为空");
    const ownerId = dto.ownerId ?? user.sub;
    const owner = await this.prisma.user.findFirst({ where: { id: ownerId, status: "ACTIVE" } });
    if (!owner) throw new BadRequestException("社区所有者不存在或不可用");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const community = await tx.community.create({
          data: {
            ...dto, name, ownerId, description: dto.description?.trim() ?? "",
            sections: { create: { name: "综合讨论" } },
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
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, id);
      const community = await tx.community.update({
        where: { id }, data: { ...dto, name: dto.name?.trim(), description: dto.description?.trim() },
      });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: id, action: "UPDATE_COMMUNITY", details: { ...dto } } });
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
    let postingRules: Prisma.InputJsonValue | typeof Prisma.DbNull | undefined;
    if (dto.postingRules === null) postingRules = Prisma.DbNull;
    if (dto.postingRules) {
      const { allowedTypes, requiredFields, effectiveAt } = dto.postingRules;
      postingRules = {
        allowedTypes: allowedTypes ?? ["NORMAL"],
        requiredFields: requiredFields ?? [],
        effectiveAt: effectiveAt ?? null,
        ...(effectiveAt && Date.parse(effectiveAt) > Date.now() ? {
          previous: activePostingRules(section?.postingRules ?? null) as Prisma.InputJsonObject | null,
        } : {}),
      };
    }
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const data = { name, sortOrder: dto.sortOrder, status: dto.status, postingRules };
      const result = section
        ? await tx.section.update({ where: { id: section.id }, data })
        : await tx.section.create({ data: { ...data, name: name!, communityId } });
      await tx.auditLog.create({
        data: { actorId: user.sub, communityId, action: section ? "UPDATE_SECTION" : "CREATE_SECTION", targetId: result.id },
      });
      return result;
    });
  }

  async joinRequests(user: AuthUser, id: number, query: JoinRequestsDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId: id, status: query.status ?? "PENDING" as const };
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
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, id);
      const request = await tx.communityJoinRequest.findFirst({ where: { id: requestId, communityId: id } });
      if (!request) throw new NotFoundException("加入申请不存在");
      if (request.status !== "PENDING") throw new ConflictException("该申请已处理");
      const joinedAt = dto.status === "APPROVED" ? new Date() : null;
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
      await tx.notification.create({
        data: {
          userId: request.userId, kind: "JOIN_REVIEW",
          message: dto.status === "APPROVED" ? "你的加入申请已通过" : "你的加入申请已被拒绝",
          data: { communityId: id, requestId, status: dto.status, reason: dto.reason?.trim() ?? null },
        },
      });
      return result;
    });
  }

  async members(user: AuthUser | undefined, id: number, query: PaginationQueryDto) {
    if (user) await this.permissions.assertCanManageCommunity(user, id);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId: id, status: "APPROVED" as const };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.communityMember.findMany({
        where, skip, take: pageSize, orderBy: { id: "asc" }, include: { user: { select: userSummary } },
      }),
      this.prisma.communityMember.count({ where }),
    ]);
    return {
      items: user ? items : items.map(({ user, role, joinedAt }) => ({ user, role, joinedAt })),
      total, page, pageSize,
    };
  }

  async updateMember(user: AuthUser, id: number, userId: number, dto: MemberDto) {
    await this.permissions.assertCanManageCommunity(user, id);
    if (dto.role !== undefined) this.permissions.assertPlatformAdmin(user);
    const { reason, ...data } = dto;
    if (!Object.keys(data).length) throw new BadRequestException("没有需要更新的成员信息");
    return this.prisma.$transaction(async (tx) => {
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
      const result = await tx.communityMember.upsert({
        where: { communityId_userId: { communityId: id, userId } },
        create: { communityId: id, userId, ...data, joinedAt: new Date() },
        update: { ...data, ...(dto.status === "LEFT" ? { role: "MEMBER" } : {}) },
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
      return result;
    });
  }
}
