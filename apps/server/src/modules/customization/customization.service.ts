import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { lockApprovedCommunityMember } from "../../common/permissions/community-member-lock";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { FieldDto, LeaderboardDto, ThemeDto } from "./customization.dto";

const profile = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const defaultTheme = { accentColor: "#31704A", mode: "SYSTEM", backgroundFileId: null };

function canEditFieldValue(field: { memberEditable: boolean; adminEditable: boolean }, own: boolean, admin: boolean) {
  return (own && field.memberEditable) || (admin && field.adminEditable);
}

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
        const kind = existing?.kind ?? dto.kind!;
        if (dto.hookEditable && kind !== "NUMBER") throw new BadRequestException("回调只能修改数值字段");
        const limits = fieldConstraints(kind, dto.constraints === undefined ? existing?.constraints : dto.constraints);
        const defaultValue = dto.defaultValue === undefined ? existing?.defaultValue : dto.defaultValue;
        if (defaultValue !== null && defaultValue !== undefined) validFieldValue(kind, limits, defaultValue);
        const data = {
          name, public: dto.public ?? undefined, active: dto.active ?? undefined,
          memberEditable: dto.memberEditable ?? undefined, adminEditable: dto.adminEditable ?? undefined,
          hookEditable: dto.hookEditable ?? undefined,
          constraints: limits,
          defaultValue: defaultValue === undefined || defaultValue === null ? Prisma.DbNull : defaultValue as Prisma.InputJsonValue,
        };
        const field = existing
          ? await tx.customField.update({ where: { id: existing.id }, data })
          : await tx.customField.create({ data: { ...data, public: dto.public ?? true, communityId, name: name!, key: dto.key!, kind: dto.kind! } });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "SAVE_CUSTOM_FIELD", targetId: field.id } });
        return field;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("该字段标识已存在");
      throw error;
    }
  }

  async profile(communityId: number, userId: number, reader?: AuthUser) {
    const admin = reader ? await this.permissions.canManageCommunity(reader, communityId) : false;
    if (reader && reader.sub !== userId && !admin) throw new ForbiddenException("没有权限访问此成员的字段");
    const member = await this.prisma.communityMember.findFirst({
      where: { communityId, userId, status: "APPROVED", user: { status: "ACTIVE" } }, select: { user: { select: profile } },
    });
    if (!member) throw new NotFoundException("社区成员不存在");
    const fields = await this.prisma.customField.findMany({
      where: { communityId, active: true, public: reader ? undefined : true },
      include: { values: { where: { userId }, select: { value: true } } }, orderBy: { id: "asc" },
    });
    return { ...member, fields: fields.map(({ values, ...field }) => ({
      ...field, value: values[0]?.value ?? field.defaultValue,
      ...(reader ? { canEdit: canEditFieldValue(field, reader.sub === userId, admin) } : {}),
    })) };
  }

  async setValue(user: AuthUser, communityId: number, userId: number, fieldId: number, value: unknown) {
    const [result] = await this.setValues(user, communityId, userId, [{ fieldId, value }]);
    return result;
  }

  async setValues(user: AuthUser, communityId: number, userId: number, values: Array<{ fieldId: number; value: unknown }>) {
    const admin = await this.permissions.canManageCommunity(user, communityId);
    if (!admin && user.sub !== userId) throw new ForbiddenException("没有权限修改此成员的字段");
    if (new Set(values.map(({ fieldId }) => fieldId)).size !== values.length) throw new BadRequestException("字段不能重复");
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockApprovedCommunityMember(tx, communityId, userId)) ||
        !(await tx.user.count({ where: { id: userId, status: "ACTIVE" } }))) throw new NotFoundException("社区成员不存在");
      if (!values.length) return [];
      const fieldIds = values.map(({ fieldId }) => fieldId);
      await tx.$queryRaw`SELECT id FROM custom_field
        WHERE community_id = ${communityId} AND id IN (${Prisma.join(fieldIds)}) ORDER BY id LOCK IN SHARE MODE`;
      const fields = await tx.customField.findMany({ where: { id: { in: fieldIds }, communityId, active: true } });
      const byId = new Map(fields.map((field) => [field.id, field]));
      const result = [];
      for (const { fieldId, value } of values) {
        const field = byId.get(fieldId);
        if (!field) throw new NotFoundException("字段不存在或未启用");
        if (!canEditFieldValue(field, user.sub === userId, admin)) throw new ForbiddenException("没有权限修改此字段");
        if (value === null) {
          await tx.customFieldValue.deleteMany({ where: { fieldId, userId } });
          result.push(null);
        } else {
          validateCustomFieldValue(field.kind, field.constraints, value);
          const data = { value: value as Prisma.InputJsonValue, numericValue: typeof value === "number" ? value : null };
          result.push(await tx.customFieldValue.upsert({ where: { fieldId_userId: { fieldId, userId } }, create: { fieldId, userId, ...data }, update: data }));
        }
      }
      return result;
    }, { isolationLevel: "ReadCommitted" });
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
    const found = await this.prisma.leaderboard.findFirst({ where, include: { field: { select: { defaultValue: true } } } });
    if (!found) throw new NotFoundException("排行榜不可用");
    const { field, ...board } = found;
    if (!board.public) {
      if (!user) throw new NotFoundException("排行榜不可用");
      await this.permissions.assertCanAccessSharedFiles(user, communityId);
    }
    const defaultValue = typeof field.defaultValue === "number" ? field.defaultValue : null;
    const direction = board.direction === "ASC" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const ranks = await this.prisma.$queryRaw<Array<{
      id: number; username: string; displayName: string; avatarUrl: string | null; value: number;
    }>>`
      SELECT u.id, u.username, u.display_name AS displayName, u.avatar_url AS avatarUrl,
             COALESCE(v.numeric_value, CAST(${defaultValue} AS DOUBLE)) AS value
      FROM community_member m
      JOIN \`user\` u ON u.id = m.user_id AND u.status = 'ACTIVE'
      LEFT JOIN custom_field_value v ON v.user_id = u.id AND v.field_id = ${board.fieldId}
      WHERE m.community_id = ${communityId} AND m.status = 'APPROVED'
        AND (v.numeric_value IS NOT NULL OR ${defaultValue} IS NOT NULL)
      ORDER BY value ${direction}, u.id ASC
      LIMIT ${board.limit}
    `;
    return { ...board, calculatedAt: new Date().toISOString(), items: ranks.map(({ value, ...user }, index) => ({ rank: index + 1, user, value })) };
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

  async theme(communityId: number, manager?: AuthUser) {
    if (manager) await this.permissions.assertCanManageCommunity(manager, communityId);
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


type FieldConstraints = { min?: number; max?: number; maxLength?: number; earliest?: string; latest?: string };

function fieldConstraints(kind: string, input: unknown): FieldConstraints {
  if (input === undefined || input === null) return {};
  if (typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("字段限制不合法");
  const { min, max, maxLength, earliest, latest } = input as Record<string, unknown>;
  if (kind === "DATE") {
    if (min !== undefined || max !== undefined || maxLength !== undefined ||
      (earliest !== undefined && !validDate(earliest)) || (latest !== undefined && !validDate(latest)) ||
      (typeof earliest === "string" && typeof latest === "string" && earliest > latest)) {
      throw new BadRequestException("日期字段范围不合法");
    }
    return { ...(validDate(earliest) ? { earliest } : {}), ...(validDate(latest) ? { latest } : {}) };
  }
  if (earliest !== undefined || latest !== undefined) throw new BadRequestException("日期限制只适用于日期字段");
  if (kind === "NUMBER") {
    if (maxLength !== undefined
      || (min !== undefined && (typeof min !== "number" || !Number.isFinite(min) || Math.abs(min) > 1e9))
      || (max !== undefined && (typeof max !== "number" || !Number.isFinite(max) || Math.abs(max) > 1e9))
      || (typeof min === "number" && typeof max === "number" && min > max)) {
      throw new BadRequestException("数值字段范围不合法");
    }
    return { ...(min !== undefined ? { min: min as number } : {}), ...(max !== undefined ? { max: max as number } : {}) };
  }
  if (min !== undefined || max !== undefined || (maxLength !== undefined && (kind !== "TEXT" || typeof maxLength !== "number"
    || !Number.isInteger(maxLength) || maxLength < 1 || maxLength > 500))) throw new BadRequestException("字段限制与类型不匹配");
  return maxLength === undefined ? {} : { maxLength: maxLength as number };
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validFieldValue(kind: string, limits: FieldConstraints, value: unknown) {
  let valid = false;
  if (kind === "NUMBER") {
    valid = typeof value === "number" && Number.isFinite(value) && value >= (limits.min ?? -1e9) && value <= (limits.max ?? 1e9);
  } else if (kind === "TEXT") {
    valid = typeof value === "string" && value.length <= (limits.maxLength ?? 500);
  } else if (kind === "BOOLEAN") {
    valid = typeof value === "boolean";
  } else if (kind === "DATE" && validDate(value)) {
    valid = (!limits.earliest || value >= limits.earliest) && (!limits.latest || value <= limits.latest);
  }
  if (!valid) throw new BadRequestException("字段值超出定义的类型或范围");
}


export function validateCustomFieldValue(kind: string, constraints: unknown, value: unknown) {
  validFieldValue(kind, fieldConstraints(kind, constraints), value);
}
