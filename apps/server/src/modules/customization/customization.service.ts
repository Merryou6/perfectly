import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { FieldDto, LeaderboardDto, ThemeDto } from "./customization.dto";

const profile = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const defaultTheme = { accentColor: "#31704A", mode: "SYSTEM", backgroundFileId: null };

@Injectable()
export class CustomizationService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}

  async fields(communityId: number, user?: AuthUser) {
    if (user) await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.customField.findMany({ where: { communityId, active: user ? undefined : true, public: user ? undefined : true }, orderBy: { id: "asc" } });
  }

  async saveField(user: AuthUser, communityId: number, dto: FieldDto, id?: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const name = dto.name?.trim();
    if ((dto.name !== undefined && !name) || (id === undefined && (!dto.key || !name || !dto.kind))) {
      throw new BadRequestException("请填写字段标识、名称与类型");
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = id === undefined ? null : await tx.customField.findFirst({ where: { id, communityId } });
        if (id !== undefined && !existing) throw new NotFoundException("字段不存在");
        if (existing && ((dto.kind && dto.kind !== existing.kind) || (dto.key && dto.key !== existing.key))) {
          throw new BadRequestException("已建立的字段不能更换类型或标识");
        }
        const data = { name, public: dto.public ?? undefined, memberEditable: dto.memberEditable ?? undefined, active: dto.active ?? undefined };
        const field = existing
          ? await tx.customField.update({ where: { id: existing.id }, data })
          : await tx.customField.create({ data: { ...data, communityId, name: name!, key: dto.key!, kind: dto.kind! } });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "SAVE_CUSTOM_FIELD", targetId: field.id } });
        return field;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("该字段标识已存在");
      throw error;
    }
  }

  async profile(communityId: number, userId: number, reader?: AuthUser) {
    if (reader && reader.sub !== userId) await this.permissions.assertCanManageCommunity(reader, communityId);
    const member = await this.prisma.communityMember.findFirst({
      where: { communityId, userId, status: "APPROVED", user: { status: "ACTIVE" } }, select: { user: { select: profile } },
    });
    if (!member) throw new NotFoundException("社区成员不存在");
    const where = { communityId, active: true, public: reader ? undefined : true };
    const fields = await this.prisma.customField.findMany({
      where, include: { values: { where: { userId }, select: { value: true } } }, orderBy: { id: "asc" },
    });
    return { ...member, fields: fields.map(({ values, ...field }) => ({ ...field, value: values[0]?.value ?? null })) };
  }

  async setValue(user: AuthUser, communityId: number, userId: number, fieldId: number, value: unknown) {
    const admin = await this.permissions.canManageCommunity(user, communityId);
    const field = await this.prisma.customField.findFirst({ where: { id: fieldId, communityId, active: true } });
    if (!field) throw new NotFoundException("字段不存在或未启用");
    if (!admin && (user.sub !== userId || !field.memberEditable)) throw new ForbiddenException("没有权限修改此字段");
    const member = await this.prisma.communityMember.count({ where: { communityId, userId, status: "APPROVED", user: { status: "ACTIVE" } } });
    if (!member) throw new NotFoundException("社区成员不存在");
    const valid = (
      (field.kind === "NUMBER" && typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1_000_000_000) ||
      (field.kind === "TEXT" && typeof value === "string" && value.length <= 500) ||
      (field.kind === "BOOLEAN" && typeof value === "boolean")
    );
    if (value !== null && !valid) throw new BadRequestException("字段值与定义的类型不匹配");
    const where = { fieldId_userId: { fieldId, userId } };
    if (value === null) {
      await this.prisma.customFieldValue.deleteMany({ where: { fieldId, userId } });
      return null;
    }
    const data = { value: value as Prisma.InputJsonValue, numericValue: typeof value === "number" ? value : null };
    return this.prisma.customFieldValue.upsert({ where, create: { fieldId, userId, ...data }, update: data });
  }

  async boards(communityId: number, user?: AuthUser) {
    if (user) await this.permissions.assertCanAccessSharedFiles(user, communityId);
    const entries = await this.prisma.leaderboard.findMany({
      where: { communityId, active: true, public: user ? undefined : true, field: { active: true, public: true } },
      orderBy: { id: "asc" },
    });
    return entries;
  }

  async manageBoards(user: AuthUser, communityId: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.leaderboard.findMany({ where: { communityId }, orderBy: { id: "asc" } });
  }

  async leaderboard(communityId: number, id: number, user?: AuthUser) {
    const where = { id, communityId, active: true, field: { active: true, public: true, kind: "NUMBER" } };
    const board = await this.prisma.leaderboard.findFirst({ where });
    if (!board) throw new NotFoundException("排行榜不可用");
    if (!board.public) {
      if (!user) throw new NotFoundException("排行榜不可用");
      await this.permissions.assertCanAccessSharedFiles(user, communityId);
    }
    const ranks = await this.prisma.customFieldValue.findMany({
      where: { fieldId: board.fieldId, numericValue: { not: null }, user: {
        status: "ACTIVE", memberships: { some: { communityId, status: "APPROVED" } },
      } },
      select: { numericValue: true, user: { select: profile } },
      orderBy: [{ numericValue: board.direction === "ASC" ? "asc" : "desc" }, { userId: "asc" }],
      take: board.limit,
    });
    return { ...board, items: ranks.map(({ numericValue, user }, index) => ({ rank: index + 1, user, value: numericValue })) };
  }

  async saveBoard(user: AuthUser, communityId: number, dto: LeaderboardDto, id?: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const existing = id === undefined ? null : await this.prisma.leaderboard.findFirst({ where: { id, communityId } });
    if (id !== undefined && !existing) throw new NotFoundException("排行榜不存在");
    const name = dto.name?.trim();
    const fieldId = dto.fieldId ?? existing?.fieldId;
    if ((dto.name !== undefined && !name) || (!existing && !name) || !fieldId) throw new BadRequestException("请填写排行榜名称及字段");
    const field = await this.prisma.customField.findFirst({ where: { id: fieldId, communityId } });
    if (!field || field.kind !== "NUMBER" || ((dto.active ?? existing?.active ?? true) && (!field.active || !field.public))) {
      throw new BadRequestException("请选择该社区已启用并公开的数值字段");
    }
    return this.prisma.$transaction(async (tx) => {
      const data = { name, fieldId, description: dto.description?.trim(), direction: dto.direction,
        limit: dto.limit ?? undefined, active: dto.active ?? undefined, public: dto.public ?? undefined };
      const board = existing
        ? await tx.leaderboard.update({ where: { id: existing.id }, data })
        : await tx.leaderboard.create({ data: { ...data, communityId, name: name! } });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "SAVE_LEADERBOARD", targetId: board.id } });
      return board;
    });
  }

  async deleteBoard(user: AuthUser, communityId: number, id: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.$transaction(async (tx) => {
      const deleted = await tx.leaderboard.deleteMany({ where: { communityId, id } });
      if (!deleted.count) throw new NotFoundException("排行榜不存在");
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "DELETE_LEADERBOARD", targetId: id } });
      return null;
    });
  }

  async theme(communityId: number) {
    const community = await this.prisma.community.findUnique({ where: { id: communityId }, select: { theme: true } });
    if (!community) throw new NotFoundException("社区不存在");
    const theme = { ...defaultTheme, ...(community.theme as Partial<ThemeDto> | null) };
    const available = theme.backgroundFileId && await this.prisma.driveFile.count({
      where: { id: theme.backgroundFileId, communityId, kind: "IMAGE", status: "READY", reviewStatus: "PUBLISHED", shared: true },
    });
    return { ...theme, backgroundFileId: available ? theme.backgroundFileId : null,
      backgroundUrl: available ? `/api/v1/files/${theme.backgroundFileId}/content` : null };
  }

  async setTheme(user: AuthUser, communityId: number, dto: ThemeDto | null, preview = false) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const previous = await this.theme(communityId);
    const theme = dto === null ? defaultTheme : {
      accentColor: dto.accentColor ?? previous.accentColor,
      mode: dto.mode ?? previous.mode,
      backgroundFileId: dto.backgroundFileId === undefined ? previous.backgroundFileId : dto.backgroundFileId,
    };
    if (theme.backgroundFileId && !(await this.prisma.driveFile.count({
      where: { id: theme.backgroundFileId, communityId, kind: "IMAGE", status: "READY", reviewStatus: "PUBLISHED", shared: true },
    }))) throw new BadRequestException("社区背景必须选择本社区已就绪的共享图片");
    if (!preview) {
      await this.prisma.$transaction(async (tx) => {
        await tx.community.update({ where: { id: communityId }, data: { theme } });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "SAVE_COMMUNITY_THEME" } });
      });
    }
    return { ...theme, backgroundUrl: theme.backgroundFileId ? `/api/v1/files/${theme.backgroundFileId}/content` : null };
  }
}
