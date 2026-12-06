import { BadRequestException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import type { EventHook, Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, AiService } from "../ai/ai.service";
import { AuthSessionEvents } from "../auth/auth-session.events";
import { validateCustomFieldValue } from "../customization/customization.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { contextFields, hookEvents, runProgram, validateProgram, type HookAction, type HookEvent } from "./hook-program";

type EventData = { actor?: AuthUser; post?: { id: number; authorId: number; postType: string }; comment?: { id: number; authorId: number } };
type HookInput = { name?: string; event?: HookEvent; program?: unknown; enabled?: boolean };

@Injectable()
export class HookService {
  private readonly logger = new Logger(HookService.name);
  private activeDispatches = 0;

  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService, private readonly ai: AiService, sessions: AuthSessionEvents) {
    sessions.on("online", (user: AuthUser) => void this.online(user));
  }

  events() {
    return hookEvents.map((event) => ({
      event, fields: contextFields[event],
      actions: event === "BEFORE_POST_VIEW" ? ["DENY"] : ["ANNOUNCE", "INCREMENT"],
    }));
  }

  async list(user: AuthUser, communityId: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    return this.prisma.eventHook.findMany({ where: { communityId }, orderBy: { id: "asc" } });
  }

  async save(user: AuthUser, dto: HookInput, scope: { id: number } | { communityId: number }) {
    const existing = "id" in scope ? await this.managed(user, scope.id) : null;
    const communityId = existing?.communityId ?? ("communityId" in scope ? scope.communityId : 0);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const event = dto.event ?? existing?.event as HookEvent | undefined;
    const name = dto.name === undefined ? existing?.name : dto.name.trim();
    if (!name || !event || !hookEvents.includes(event)) throw new BadRequestException("请填写回调名称并选择有效事件");
    const program = validateProgram(event, dto.program ?? existing?.program);
    await this.validateFields(communityId, program.actions);
    const changed = dto.program !== undefined || dto.event !== undefined;
    if (dto.enabled && (!existing || changed)) throw new BadRequestException("请先保存规则，再单独启用回调");
    return this.prisma.$transaction(async (tx) => {
      const enabled = changed ? false : dto.enabled ?? existing?.enabled ?? false;
      const data = { name, event, program, enabled };
      const result = existing
        ? await tx.eventHook.update({ where: { id: existing.id }, data })
        : await tx.eventHook.create({ data: { ...data, communityId } });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: result.id, action: "SAVE_EVENT_HOOK", details: { enabled } } });
      return result;
    });
  }

  async remove(user: AuthUser, id: number) {
    const hook = await this.managed(user, id);
    return this.prisma.$transaction(async (tx) => {
      await tx.eventHook.delete({ where: { id } });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: hook.communityId, targetId: id, action: "DELETE_EVENT_HOOK", details: { name: hook.name } } });
      return null;
    });
  }

  async validate(user: AuthUser, id: number, input: unknown) {
    const hook = await this.managed(user, id);
    const event = hook.event as HookEvent;
    const program = validateProgram(event, input ?? hook.program);
    await this.validateFields(hook.communityId, program.actions);
    return { valid: true, event, program };
  }

  async test(user: AuthUser, id: number, input: unknown) {
    const hook = await this.managed(user, id);
    const event = hook.event as HookEvent;
    if (input !== undefined && (input === null || typeof input !== "object" || Array.isArray(input))) throw new BadRequestException("样例事件必须是对象");
    const context: Record<string, string | number | boolean | null> = {};
    for (const [key, value] of Object.entries(input ?? {})) {
      if (!(contextFields[event] as readonly string[]).includes(key) || (value !== null && !["string", "number", "boolean"].includes(typeof value))) {
        throw new BadRequestException("样例事件包含不受支持的字段或值");
      }
      const expected = key.endsWith(".id") || key.endsWith("Id") ? "number" : "string";
      if (value !== null && (typeof value !== expected || (typeof value === "string" && value.length > 255))) {
        throw new BadRequestException(`样例字段 ${key} 类型或长度不合法`);
      }
      context[key] = value as string | number | boolean | null;
    }
    const program = validateProgram(event, hook.program);
    await this.validateFields(hook.communityId, program.actions);
    const actions = runProgram(program, { "community.id": hook.communityId, "event.time": new Date().toISOString(), ...context });
    const info = { matched: actions.length > 0, actions };
    await this.prisma.eventHookRun.create({ data: { hookId: id, hookName: hook.name, test: true, success: true, info } });
    return info;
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

  async generate(user: AuthUser, communityId: number, event: HookEvent, prompt: string) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    if (!prompt.trim()) throw new BadRequestException("请输入规则描述");
    const fields = await this.prisma.customField.findMany({
      where: { communityId, kind: "NUMBER", active: true, memberEditable: true }, select: { key: true, name: true },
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
        where: { userId: user.sub, status: "APPROVED", community: { hooks: { some: { event: "USER_ONLINE", enabled: true } } } },
        select: { communityId: true }, take: 50,
      });
      for (const { communityId } of memberships) await this.dispatch(communityId, "USER_ONLINE", { actor: user });
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : "上线回调失败");
    }
  }

  async dispatch(communityId: number, event: HookEvent, data: EventData = {}) {
    if (this.activeDispatches >= 32) return null;
    this.activeDispatches++;
    try {
      const community = await this.prisma.community.findUnique({
        where: { id: communityId },
        select: { name: true, hooks: { where: { event, enabled: true }, take: 8, orderBy: { id: "asc" } } },
      });
      if (!community) return null;
      const context = Object.freeze({
        "community.id": communityId, "community.name": community.name, "event.time": new Date().toISOString(),
        "actor.id": data.actor?.sub ?? null, "actor.role": data.actor?.role ?? null,
        "post.id": data.post?.id ?? null, "post.authorId": data.post?.authorId ?? null, "post.type": data.post?.postType ?? null,
        "comment.id": data.comment?.id ?? null, "comment.authorId": data.comment?.authorId ?? null,
      });
      for (const hook of community.hooks) {
        try {
          const actions = runProgram(validateProgram(event, hook.program), context);
          if (!actions.length) continue;
          const deny = actions.find((action) => action.type === "DENY");
          if (deny?.type === "DENY") {
            await this.prisma.eventHookRun.create({
              data: { hookId: hook.id, hookName: hook.name, success: true, info: { result: "DENY", postId: data.post?.id ?? null } },
            });
            return deny.text;
          }
          if (data.actor) await this.apply(hook, actions, data.actor.sub);
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 255) : "回调执行失败";
          await this.prisma.eventHookRun.create({
            data: { hookId: hook.id, hookName: hook.name, success: false, info: { error: message } },
          }).catch((logError) => this.logger.warn(logError instanceof Error ? logError.message : "回调日志写入失败"));
        }
      }
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : "回调调度失败");
    } finally {
      this.activeDispatches--;
    }
    return null;
  }

  private async apply(hook: EventHook, actions: HookAction[], actorId: number) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM event_hook WHERE id = ${hook.id} FOR UPDATE`;
      const current = await tx.eventHook.findFirst({ where: { id: hook.id, enabled: true } });
      if (!current || JSON.stringify(current.program) !== JSON.stringify(hook.program)) return;
      const recent = await tx.eventHookRun.findFirst({
        where: { hookId: hook.id, test: false, success: true, createdAt: { gte: new Date(Date.now() - 5000) } }, select: { id: true },
      });
      if (recent) return;
      for (const action of actions) {
        if (action.type === "ANNOUNCE") {
          await tx.communityAnnouncement.create({ data: { communityId: hook.communityId, text: action.text } });
        }
        if (action.type === "INCREMENT") await this.increment(tx, hook.communityId, actorId, action);
      }
      await tx.eventHookRun.create({
        data: { hookId: hook.id, hookName: hook.name, success: true, info: { actorId, actions: actions.map(({ type }) => type) } },
      });
    }, { maxWait: 500, timeout: 1500 });
  }

  private async increment(tx: Prisma.TransactionClient, communityId: number, userId: number, action: Extract<HookAction, { type: "INCREMENT" }>) {
    const field = await tx.customField.findFirst({ where: { communityId, key: action.fieldKey, kind: "NUMBER", active: true, memberEditable: true } });
    if (!field) throw new BadRequestException("回调未获准修改该字段");
    const approved = await tx.communityMember.count({ where: { communityId, userId, status: "APPROVED" } });
    if (!approved) return;
    const where = { fieldId_userId: { fieldId: field.id, userId } };
    const current = await tx.customFieldValue.findUnique({ where });
    const value = (current?.numericValue ?? (typeof field.defaultValue === "number" ? field.defaultValue : 0)) + action.amount;
    validateCustomFieldValue(field.kind, field.constraints, value);
    await tx.customFieldValue.upsert({ where, create: { fieldId: field.id, userId, value, numericValue: value }, update: { value, numericValue: value } });
  }

  private async validateFields(communityId: number, actions: HookAction[]) {
    const keys = new Set(actions.flatMap((action) => action.type === "INCREMENT" ? [action.fieldKey] : []));
    if (keys.size && await this.prisma.customField.count({
      where: { communityId, key: { in: [...keys] }, kind: "NUMBER", active: true, memberEditable: true },
    }) !== keys.size) throw new BadRequestException("回调使用了未开放的数值字段");
  }

  private async managed(user: AuthUser, id: number) {
    const hook = await this.prisma.eventHook.findUnique({ where: { id } });
    if (!hook) throw new NotFoundException("回调不存在");
    await this.permissions.assertCanManageCommunity(user, hook.communityId);
    return hook;
  }
}
