import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { PublishCommunityAnnouncementInput } from "@perfectly/contracts";
import { lockApprovedCommunityMember } from "../../common/permissions/community-member-lock";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Prisma, type CustomField, type EventHook } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, AiService } from "../ai/ai.service";
import { AuthSessionEvents } from "../auth/auth-session.events";
import { lockCommunity } from "../community/community-management.service";
import { validateCustomFieldValue } from "../customization/customization.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { contextFields, contextFieldType, hookEventDescription, hookEvents, runProgram, validateProgram, type HookAction, type HookEvent } from "./hook-program";

type EventData = { actor?: Pick<AuthUser, "sub" | "role">; post?: { id: number; authorId: number; postType: string }; comment?: { id: number; authorId: number } };
type HookInput = { name?: string; event?: HookEvent; program?: unknown; enabled?: boolean; version?: number };
type LockedField = { field: CustomField; value: number };

function failureInfo(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return { error: "数据库未能完成回调操作", code: error.code };
  if (error instanceof BadRequestException || error instanceof ConflictException) return { error: error.message };
  return { error: "回调执行失败" };
}

@Injectable()
export class HookService {
  private readonly logger = new Logger(HookService.name);
  private activeDispatches = 0;

  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService, private readonly ai: AiService, sessions: AuthSessionEvents) {
    sessions.on("online", (user: AuthUser) => void this.online(user));
  }

  events() {
    return hookEvents.map((event) => ({
      event, description: hookEventDescription[event], fields: contextFields[event],
      fieldTypes: Object.fromEntries(contextFields[event].map((field) => [field, contextFieldType(field)])),
      actions: event === "BEFORE_POST_VIEW" ? ["DENY"] : ["ANNOUNCE", "INCREMENT"],
    }));
  }

  async list(user: AuthUser, communityId: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.eventHook.findMany({ where: { communityId }, orderBy: { id: "asc" } });
  }

  async save(user: AuthUser, dto: HookInput, scope: { id: number } | { communityId: number }) {
    const existing = "id" in scope ? await this.managed(user, scope.id) : null;
    if (existing?.deletedAt) throw new NotFoundException("回调已删除");
    if (existing && dto.version !== undefined && existing.version !== dto.version) throw new ConflictException("回调已更新，请重新加载");
    const communityId = existing?.communityId ?? ("communityId" in scope ? scope.communityId : 0);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const event = dto.event ?? existing?.event as HookEvent | undefined;
    const name = dto.name === undefined ? existing?.name : dto.name.trim();
    if (!name || !event || !hookEvents.includes(event)) throw new BadRequestException("请填写回调名称并选择有效事件");
    const program = validateProgram(event, dto.program ?? existing?.program);
    const changed = dto.program !== undefined || dto.event !== undefined;
    if (changed || dto.enabled !== false) await this.validateFields(communityId, program.actions);
    if (dto.enabled && (!existing || changed)) throw new BadRequestException("请先保存规则，再单独启用回调");
    return this.prisma.$transaction(async (tx) => {
      const enabled = changed ? false : dto.enabled ?? existing?.enabled ?? false;
      if (enabled) {
        await lockCommunity(tx, communityId);
        const peers = await tx.eventHook.count({ where: { communityId, event, enabled: true, deletedAt: null, ...(existing ? { id: { not: existing.id } } : {}) } });
        if (peers >= 8) throw new ConflictException("同一事件最多启用 8 个回调");
      }
      const data = { name, event, program, enabled };
      let result: EventHook;
      if (existing) {
        const updated = await tx.eventHook.updateMany({
          where: { id: existing.id, version: existing.version, deletedAt: null }, data: { ...data, version: { increment: 1 } },
        });
        if (!updated.count) throw new ConflictException("回调已更新，请重新加载");
        result = await tx.eventHook.findUniqueOrThrow({ where: { id: existing.id } });
      } else {
        result = await tx.eventHook.create({ data: { ...data, communityId } });
      }
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: result.id, action: "SAVE_EVENT_HOOK", details: { enabled } } });
      return result;
    });
  }

  async remove(user: AuthUser, id: number, version?: number) {
    const hook = await this.managed(user, id);
    if (hook.deletedAt) throw new NotFoundException("回调已删除");
    if (hook.enabled) throw new ConflictException("请停用回调后再删除");
    if (version !== undefined && hook.version !== version) throw new ConflictException("回调已更新，请重新加载");
    return this.prisma.$transaction(async (tx) => {
      const archived = await tx.eventHook.updateMany({
        where: { id, version: hook.version, enabled: false, deletedAt: null }, data: { deletedAt: new Date(), version: { increment: 1 } },
      });
      if (!archived.count) throw new ConflictException("回调已更新，请重新加载");
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: hook.communityId, targetId: id, action: "DELETE_EVENT_HOOK", details: { name: hook.name } } });
      return null;
    });
  }

  async validate(user: AuthUser, id: number, input: unknown) {
    const hook = await this.managed(user, id);
    if (hook.deletedAt) throw new NotFoundException("回调已删除");
    const event = hook.event as HookEvent;
    const program = validateProgram(event, input ?? hook.program);
    await this.validateFields(hook.communityId, program.actions);
    return { valid: true, event, program };
  }

  async test(user: AuthUser, id: number, input: unknown) {
    const hook = await this.managed(user, id);
    if (hook.deletedAt) throw new NotFoundException("回调已删除");
    const info = await this.preview(user, hook.communityId, hook.event as HookEvent, hook.program, input);
    await this.prisma.eventHookRun.create({ data: { hookId: id, hookName: hook.name, test: true, success: true, info } });
    return info;
  }

  async preview(user: AuthUser, communityId: number, event: HookEvent, inputProgram: unknown, input: unknown) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    if (input !== undefined && (input === null || typeof input !== "object" || Array.isArray(input))) throw new BadRequestException("样例事件必须是对象");
    const context: Record<string, string | number | boolean | null> = {};
    for (const [key, value] of Object.entries(input ?? {})) {
      if (!(contextFields[event] as readonly string[]).includes(key) || (value !== null && !["string", "number", "boolean"].includes(typeof value))) {
        throw new BadRequestException("样例事件包含不受支持的字段或值");
      }
      const expected = contextFieldType(key);
      if (value !== null && (typeof value !== expected || (typeof value === "string" && value.length > 255))) {
        throw new BadRequestException(`样例字段 ${key} 类型或长度不合法`);
      }
      context[key] = value as string | number | boolean | null;
    }
    const program = validateProgram(event, inputProgram);
    await this.validateFields(communityId, program.actions);
    const community = await this.prisma.community.findUniqueOrThrow({
      where: { id: communityId }, select: { name: true, status: true, memberPostingOnly: true },
    });
    const actorSignedIn = context["actor.signedIn"] ?? typeof context["actor.id"] === "number";
    const matching = runProgram(program, {
      "community.name": community.name, "community.status": community.status, "community.memberPostingOnly": community.memberPostingOnly,
      "event.time": new Date().toISOString(), ...context, "community.id": communityId, "actor.signedIn": actorSignedIn,
    });
    const actions = matching.filter((action) => action.type !== "INCREMENT" || (actorSignedIn === true && typeof context["actor.id"] === "number"));
    return { matched: matching.length > 0, actions,
      notes: matching.length !== actions.length ? ["访客没有可更新的个人字段，已跳过增量操作。"] : [] };
  }

  async runs(user: AuthUser, id: number, query: PaginationQueryDto) {
    await this.managed(user, id);
    const { page, pageSize, skip } = pagination(query);
    const where = { hookId: id };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.eventHookRun.findMany({ where, orderBy: { id: "desc" }, skip, take: pageSize }),
      this.prisma.eventHookRun.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async announcements(communityId: number, query: PaginationQueryDto) {
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.communityAnnouncement.findMany({ where, skip, take: pageSize, orderBy: { id: "desc" } }),
      this.prisma.communityAnnouncement.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async publishAnnouncement(user: AuthUser, communityId: number, input: PublishCommunityAnnouncementInput) {
    const text = input.text.trim();
    return this.prisma.$transaction(async (tx) => {
      await lockCommunity(tx, communityId);
      const { status } = await tx.community.findUniqueOrThrow({ where: { id: communityId }, select: { status: true } });
      if (status !== "NORMAL") throw new NotFoundException("社区已停用");
      await this.permissions.assertCanManageCommunity(user, communityId, tx);

      const audit = { actorId: user.sub, communityId, action: "PUBLISH_ANNOUNCEMENT" };
      const previous = await tx.auditLog.findFirst({
        where: { ...audit, details: { path: "$.clientRequestId", equals: input.clientRequestId } },
        select: { targetId: true },
      });
      const select = { id: true, text: true, createdAt: true } as const;
      if (previous?.targetId != null) {
        const announcement = await tx.communityAnnouncement.findUniqueOrThrow({ where: { id: previous.targetId, communityId }, select });
        if (announcement.text !== text) throw new ConflictException("此发布请求已使用其他公告内容");
        return announcement;
      }

      const announcement = await tx.communityAnnouncement.create({ data: { communityId, text }, select });
      await tx.auditLog.create({ data: { ...audit, targetId: announcement.id, details: { clientRequestId: input.clientRequestId, title: text.split("\n", 1)[0] } } });
      return announcement;
    });
  }

  async generate(user: AuthUser, communityId: number, event: HookEvent, prompt: string) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    if (!prompt.trim()) throw new BadRequestException("请输入规则描述");
    const fields = await this.prisma.customField.findMany({
      where: { communityId, kind: "NUMBER", active: true, hookEditable: true }, select: { key: true, name: true },
    });
    try {
      const result = await this.ai.generate("HOOKS",
        "仅返回 JSON {summary:string, program:{when:[{field,op,value}],actions:[...]}, unsupported:string[]}。不要生成 JavaScript。操作符 eq,ne,gt,lt,contains。DENY/ANNOUNCE 需要 text，INCREMENT 需要 fieldKey 和 amount。",
        { request: prompt, event, fields: contextFields[event], valueFields: fields,
          actions: event === "BEFORE_POST_VIEW" ? ["DENY"] : ["ANNOUNCE", "INCREMENT"] },
      ) as { summary?: unknown; program?: unknown; unsupported?: unknown } | null;
      if (typeof result?.summary !== "string" || result.summary.length > 255) throw new AiRequestError("INVALID_OUTPUT", "模型没有生成有效说明");
      const unsupported = Array.isArray(result.unsupported) ? result.unsupported.filter((item): item is string => typeof item === "string").slice(0, 10).map((item) => item.slice(0, 160)) : [];
      const program = result.program === null && unsupported.length ? null : validateProgram(event, result.program);
      if (program) await this.validateFields(communityId, program.actions);
      const model = this.ai.metadata("HOOKS");
      await this.prisma.auditLog.create({ data: { actorId: user.sub, communityId, action: "GENERATE_HOOK_DRAFT", details: { prompt, event, program, model } } });
      return { event, summary: result.summary, program, unsupported, model, enabled: false };
    } catch (error) {
      if (error instanceof AiRequestError) throw new ServiceUnavailableException(error.message);
      throw error;
    }
  }

  async online(user: AuthUser) {
    try {
      const memberships = await this.prisma.communityMember.findMany({
        where: { userId: user.sub, status: "APPROVED", community: { hooks: { some: { event: "USER_ONLINE", enabled: true, deletedAt: null } } } },
        select: { communityId: true }, take: 50,
      });
      for (const { communityId } of memberships) await this.dispatch(communityId, "USER_ONLINE", { actor: user });
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : "上线回调失败");
    }
  }

  async dispatch(communityId: number, event: HookEvent, data: EventData = {}) {
    const controlsAccess = event === "BEFORE_POST_VIEW";
    // Best-effort side effects and access decisions cannot share a drop-on-overload queue.
    if (!controlsAccess && this.activeDispatches >= 32) return null;
    if (!controlsAccess) this.activeDispatches++;
    try {
      const community = await this.prisma.community.findUnique({
        where: { id: communityId },
        select: { name: true, status: true, memberPostingOnly: true, ownerId: true, hooks: { where: { event, enabled: true, deletedAt: null }, take: 8, orderBy: { id: "asc" } } },
      });
      if (!community?.hooks.length) return null;
      const membership = data.actor && data.actor.sub !== community.ownerId
        ? await this.prisma.communityMember.findUnique({
          where: { communityId_userId: { communityId, userId: data.actor.sub } }, select: { status: true, role: true },
        }) : null;
      const communityRole = data.actor?.sub === community.ownerId ? "OWNER" : membership?.status === "APPROVED" ? membership.role : null;
      const context = Object.freeze({
        "community.id": communityId, "community.name": community.name, "event.time": new Date().toISOString(),
        "community.status": community.status, "community.memberPostingOnly": community.memberPostingOnly,
        "actor.id": data.actor?.sub ?? null, "actor.role": data.actor?.role ?? null,
        "actor.signedIn": Boolean(data.actor), "actor.communityRole": communityRole,
        "post.id": data.post?.id ?? null, "post.authorId": data.post?.authorId ?? null, "post.type": data.post?.postType ?? null,
        "comment.id": data.comment?.id ?? null, "comment.authorId": data.comment?.authorId ?? null,
      });
      for (const hook of community.hooks) {
        try {
          const actions = runProgram(validateProgram(event, hook.program), context);
          if (!actions.length) continue;
          const deny = actions.find((action) => action.type === "DENY");
          if (deny?.type === "DENY") {
            try {
              await this.prisma.eventHookRun.create({
                data: { hookId: hook.id, hookName: hook.name, success: true, info: { result: "DENY", postId: data.post?.id ?? null } },
              });
            } catch (error) {
              this.logger.warn({ message: "回调日志写入失败", hookId: hook.id, ...failureInfo(error) });
            }
            return deny.text;
          }
          const executable = data.actor ? actions : actions.filter((action) => action.type === "ANNOUNCE");
          if (executable.length) await this.apply(hook, executable, data.actor?.sub ?? null);
        } catch (error) {
          const info = failureInfo(error);
          await this.prisma.eventHookRun.create({
            data: { hookId: hook.id, hookName: hook.name, success: false, info },
          }).catch((logError) => this.logger.warn({ message: "回调日志写入失败", hookId: hook.id, ...failureInfo(logError) }));
          if (controlsAccess) throw error;
        }
      }
    } catch (error) {
      this.logger.warn({ message: "回调调度失败", communityId, event, ...failureInfo(error) });
      if (controlsAccess) throw new ServiceUnavailableException("暂时无法验证帖子查看权限");
    } finally {
      if (!controlsAccess) this.activeDispatches--;
    }
    return null;
  }

  private async apply(hook: EventHook, actions: HookAction[], actorId: number | null) {
    await this.prisma.$transaction(async (tx) => {
      // Announcements write a community foreign key. Lock that parent first,
      // consistently with community management, without blocking other hooks.
      if (actions.some(({ type }) => type === "ANNOUNCE")) {
        await tx.$queryRaw`SELECT id FROM community WHERE id = ${hook.communityId} LOCK IN SHARE MODE`;
      }
      await tx.$queryRaw`SELECT id FROM event_hook WHERE id = ${hook.id} FOR UPDATE`;
      const current = await tx.eventHook.findFirst({ where: { id: hook.id, enabled: true, deletedAt: null } });
      if (!current || current.version !== hook.version) return;
      const recent = await tx.eventHookRun.findFirst({
        where: { hookId: hook.id, test: false, success: true, createdAt: { gte: new Date(Date.now() - 5000) } }, select: { id: true },
      });
      if (recent) return;
      const values = actorId === null ? new Map<string, LockedField>() :
        await this.lockIncrementValues(tx, hook.communityId, actorId, actions);
      for (const action of actions) {
        if (action.type === "ANNOUNCE") {
          await tx.communityAnnouncement.create({ data: { communityId: hook.communityId, text: action.text } });
        }
        if (action.type === "INCREMENT" && actorId !== null) {
          const entry = values.get(action.fieldKey);
          if (entry) {
            const value = entry.value + action.amount;
            validateCustomFieldValue(entry.field.kind, entry.field.constraints, value);
            const fieldId = entry.field.id;
            const data = { value, numericValue: value };
            await tx.customFieldValue.upsert({
              where: { fieldId_userId: { fieldId, userId: actorId } },
              create: { fieldId, userId: actorId, ...data }, update: data,
            });
            entry.value = value;
          }
        }
      }
      await tx.eventHookRun.create({
        data: { hookId: hook.id, hookName: hook.name, success: true, info: { actorId, actions: actions.map(({ type }) => type) } },
      });
    }, { isolationLevel: "ReadCommitted", maxWait: 500, timeout: 1500 });
  }

  private async lockIncrementValues(tx: Prisma.TransactionClient, communityId: number, userId: number, actions: HookAction[]) {
    const keys = [...new Set(actions.flatMap((action) => action.type === "INCREMENT" ? [action.fieldKey] : []))];
    const values = new Map<string, LockedField>();
    if (!keys.length || !(await lockApprovedCommunityMember(tx, communityId, userId))) return values;
    await tx.$queryRaw`SELECT id FROM custom_field
      WHERE community_id = ${communityId} AND \`key\` IN (${Prisma.join(keys)}) ORDER BY id LOCK IN SHARE MODE`;
    const fields = await tx.customField.findMany({
      where: { communityId, key: { in: keys }, kind: "NUMBER", active: true, hookEditable: true }, orderBy: { id: "asc" },
    });
    if (fields.length !== keys.length) throw new BadRequestException("回调未获准修改该字段");
    const rows = await tx.customFieldValue.findMany({
      where: { userId, fieldId: { in: fields.map(({ id }) => id) } }, select: { fieldId: true, numericValue: true },
    });
    const byId = new Map(rows.map((row) => [row.fieldId, row.numericValue]));
    for (const field of fields) {
      const initial = typeof field.defaultValue === "number" ? field.defaultValue : 0;
      values.set(field.key, { field, value: byId.get(field.id) ?? initial });
    }
    return values;
  }

  private async validateFields(communityId: number, actions: HookAction[]) {
    const keys = new Set(actions.flatMap((action) => action.type === "INCREMENT" ? [action.fieldKey] : []));
    if (keys.size && await this.prisma.customField.count({
      where: { communityId, key: { in: [...keys] }, kind: "NUMBER", active: true, hookEditable: true },
    }) !== keys.size) throw new BadRequestException("请在数值字段的值编辑权限中勾选“回调”");
  }

  private async managed(user: AuthUser, id: number) {
    const hook = await this.prisma.eventHook.findUnique({ where: { id } });
    if (!hook) throw new NotFoundException("回调不存在");
    await this.permissions.assertCanManageCommunity(user, hook.communityId);
    return hook;
  }
}
