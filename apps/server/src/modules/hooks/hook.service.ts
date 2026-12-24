import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { GeneratedScript, PublishCommunityAnnouncementInput } from "@perfectly/contracts";
import { randomUUID } from "node:crypto";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Prisma, type EventHook } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, AiService } from "../ai/ai.service";
import { lockCommunity } from "../community/lock-community";
import { applyFieldChanges, readMemberFields } from "../customization/hook-fields";
import { notifyCommunityMember } from "../social/hook-notification";
import type { AuthUser } from "../auth/current-user.decorator";
import { catalog, hookEvents, storedScript, projectEvent, type HookEvent, type EventData } from "./hook-program";
import { compileScript, ScriptFailure, withEngine, type ScriptOutput } from "./hook-engine";
import { PresenceService } from "./presence.service";

type HookInput = { name?: string; event?: HookEvent; script?: string; enabled?: boolean; version?: number };
const blocking = (event: HookEvent) => event.startsWith("BEFORE_");
function publicHook({ id, name, event, program, version, communityId, enabled }: EventHook) {
  return { id, name, event, version, communityId, enabled, script: storedScript(program) };
}
async function check(script: string) {
  try { await compileScript(script); }
  catch (error) {
    if (error instanceof ScriptFailure) throw new BadRequestException(`第${error.line}行第${error.column}列，${error.message}`);
    throw new ServiceUnavailableException("回调引擎暂不可用");
  }
}
@Injectable()
export class HookService {
  private readonly logger = new Logger(HookService.name);
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly ai: AiService, private readonly presence: PresenceService) {}

  async onModuleInit() {
    this.presence.online = (id, actor) => this.dispatch(id, "USER_ONLINE", { actor });
    const old = await this.prisma.eventHook.findMany({ where: { deletedAt: null }, select: { id: true, program: true, version: true } });
    let count = 0;
    for (const { id, program, version } of old) {
      if (!program || typeof program !== "object" || Array.isArray(program) || program.format || !Array.isArray(program.actions)) continue;
      count += (await this.prisma.eventHook.updateMany({ where: { id, version, deletedAt: null },
        data: { enabled: false, deletedAt: new Date(), version: { increment: 1 } } })).count;
    }
    this.logger.log(`已归档旧版回调 ${count} 条`);
  }
  events() { return catalog; }
  async list(user: AuthUser, communityId: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const hooks = await this.prisma.eventHook.findMany({ where: { communityId, deletedAt: null }, orderBy: { id: "asc" } });
    return hooks.filter(h => storedScript(h.program)).map(publicHook);
  }
  async save(user: AuthUser, dto: HookInput, scope: { id: number } | { communityId: number }) {
    const existing = "id" in scope ? await this.managed(user, scope.id) : null;
    if (existing?.deletedAt) throw new NotFoundException("回调已删除");
    if (existing && dto.version !== existing.version) throw new ConflictException("回调已更新，请重新加载");
    const communityId = existing?.communityId ?? ("communityId" in scope ? scope.communityId : 0);
    await this.permissions.assertCanManageCommunity(user, communityId);
    const toggle = dto.enabled !== undefined;
    if ((toggle && (!existing || typeof dto.enabled !== "boolean" || dto.name !== undefined || dto.event !== undefined || dto.script !== undefined)) ||
      (!existing && dto.version !== undefined)) throw new BadRequestException("请先保存回调，再单独启用");
    const name = toggle ? existing!.name : dto.name?.trim();
    const event = toggle ? existing!.event as HookEvent : dto.event;
    const script = toggle ? storedScript(existing!.program) : dto.script;
    if (!name || !event || !hookEvents.includes(event) || !script) throw new BadRequestException("请填写名称、事件和脚本");
    const enabled = dto.enabled ?? existing?.enabled ?? false;
    if (!toggle || enabled) await check(script);
    return this.prisma.$transaction(async tx => {
      await lockCommunity(tx, communityId);
      await this.permissions.assertCanManageCommunity(user, communityId, tx);
      if (enabled && await tx.eventHook.count({ where: { communityId, event, enabled: true, deletedAt: null,
        ...(existing ? { id: { not: existing.id } } : {}) } }) >= 8) throw new ConflictException("同一事件最多启用 8 个回调");
      const data = { name, event, program: { format: "js-v1", script }, enabled };
      let result: EventHook;
      if (existing) {
        const changed = await tx.eventHook.updateMany({ where: { id: existing.id, version: existing.version, deletedAt: null },
          data: { ...data, version: { increment: 1 } } });
        if (!changed.count) throw new ConflictException("回调已更新，请重新加载");
        result = await tx.eventHook.findUniqueOrThrow({ where: { id: existing.id } });
      } else result = await tx.eventHook.create({ data: { ...data, communityId } });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: result.id, action: "SAVE_EVENT_HOOK", details: { enabled, event, version: result.version } } });
      return publicHook(result);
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
    const fields = await this.prisma.customField.findMany({ where: { communityId, active: true, OR: [{ public: true }, { hookEditable: true }] },
      select: { key: true, kind: true, hookEditable: true } });
    try {
      const draft = await this.ai.generate("HOOKS",
        "只返回JSON {script:string|null,summary:string,unsupported:string[]}。script为同步JavaScript函数体，直接用事件参数和方法。只允许写user.fields中hookEditable为真的字段，退出社区时所有字段只读。前置返回false拒绝，true或不返回放行，后置不改变业务。禁止网络、导入、异步和未列出的方法。不能满足时script为null并列出unsupported。",
        { request: prompt, event: catalog.find(item => item.event === event), fields }) as GeneratedScript | null;
      if (!draft || typeof draft.summary !== "string" || draft.summary.length > 255 || !Array.isArray(draft.unsupported) ||
        !draft.unsupported.every(value => typeof value === "string" && value.length <= 160) ||
        (typeof draft.script !== "string" && !(draft.script === null && draft.unsupported.length))) throw new AiRequestError("INVALID_OUTPUT", "模型没有生成有效脚本");
      if (draft.script !== null) await check(draft.script);
      const { script, summary, unsupported } = draft;
      await this.prisma.auditLog.create({ data: { communityId, actorId: user.sub, action: "GENERATE_HOOK_DRAFT", details: { event, model: this.ai.metadata("HOOKS") } } });
      return { script, summary, unsupported };
    } catch (error) {
      if (error instanceof AiRequestError || error instanceof BadRequestException) throw new ServiceUnavailableException(error.message);
      throw error;
    }
  }

  async dispatch(communityId: number, event: HookEvent, data: EventData = {}): Promise<string | null> {
    const eventId = randomUUID();
    try {
      const hooks = await this.prisma.eventHook.findMany({ where: { communityId, event, enabled: true, deletedAt: null }, orderBy: { id: "asc" }, take: 8 });
      for (const hook of hooks) {
        const script = storedScript(hook.program);
        if (!script) continue;
        const start = Date.now();
        const info = { version: hook.version, event, eventId, userId: data.actor?.sub ?? 0 };
        const run = { hookId: hook.id, hookName: hook.name };
        try {
          const result = await withEngine(script, execute => this.prisma.$transaction(async tx => {
            await tx.$queryRaw`SELECT id FROM community WHERE id = ${communityId} LOCK IN SHARE MODE`;
            await tx.$queryRaw`SELECT id FROM event_hook WHERE id = ${hook.id} LOCK IN SHARE MODE`;
            if (!await tx.eventHook.count({ where: { id: hook.id, version: hook.version, enabled: true, deletedAt: null } })) return;
            const community = await tx.community.findFirstOrThrow({ where: { id: communityId, status: "NORMAL" },
              select: { name: true, ownerId: true, _count: { select: { members: { where: { status: "APPROVED" } } } } } });
            const leaving = event === "AFTER_MEMBER_LEAVE";
            const member = leaving ? data.snapshot : await readMemberFields(tx, communityId, info.userId);
            if (!member || member.id !== info.userId) throw new BadRequestException("成员不可用");
            const writable = leaving ? new Map() : member.writable;
            const projection = await projectEvent(tx, communityId, data);
            for (const key of Object.keys(projection)) {
              if (!Object.hasOwn(catalog.find(item => item.event === event)!.parameters, key)) delete projection[key];
            }
            const input = {
              event: { id: eventId, type: event, time: new Date(start).toISOString(), source: data.source ?? "USER" },
              community: { id: communityId, name: community.name, memberCount: community._count.members },
              user: { id: member.id, name: member.name, role: community.ownerId === member.id ? "OWNER" : member.role, fields: member.fields },
              ...projection,
            };
            const output = await execute({ input, writable: [...writable.keys()], defaults: member.defaults, blocking: blocking(event) });
            this.validateOutput(output, leaving);
            await applyFieldChanges(tx, member.id, writable, output.changes);
            for (const { type, text } of output.actions) {
              if (type === "NOTIFY") await notifyCommunityMember(tx, member.id, communityId, text);
              if (type === "ANNOUNCE") await tx.communityAnnouncement.create({ data: { communityId, text } });
            }
            await tx.eventHookRun.create({ data: { ...run, success: true, info: { ...info, durationMs: Date.now() - start,
              status: output.denied ? "DENIED" : "SUCCESS", logs: output.logs } } });
            return output;
          }, { isolationLevel: "ReadCommitted", timeout: 4000, maxWait: 1000 }));
          if (!result) continue;
          for (const { type, text } of result.actions) {
            if (type === "BROADCAST" || (type === "ALERT" && !result.denied && data.actor?.sessionId)) {
              await this.presence.deliver(communityId, text, type === "ALERT" ? data.actor?.sessionId : undefined)
                .catch(() => this.logger.warn({ eventId, hookId: hook.id, message: "回调消息投递失败" }));
            }
          }
          if (result.denied && blocking(event)) return result.actions.filter(a => a.type === "ALERT").at(-1)?.text ?? "本次操作未通过社区规则";
        } catch (error) {
          const failure = error instanceof ScriptFailure ? error : undefined;
          const message = failure?.message ?? (error instanceof BadRequestException ? error.message : "回调事务未完成");
          await this.prisma.eventHookRun.create({ data: { ...run, success: false, info: { ...info, durationMs: Date.now() - start,
            status: failure?.timeout ? "TIMEOUT" : "ERROR", logs: [], error: message, line: failure?.line, column: failure?.column } } })
            .catch(() => this.logger.warn({ eventId, hookId: hook.id, message: "回调日志写入失败" }));
          if (blocking(event)) return "社区规则执行失败，请稍后重试或联系社区管理员";
        }
      }
    } catch {
      this.logger.warn({ eventId, communityId, event, message: "回调调度失败" });
      if (blocking(event)) throw new ServiceUnavailableException("暂时无法验证社区规则");
    }
    return null;
  }
  private validateOutput(output: ScriptOutput, leaving: boolean) {
    if (!output || !Array.isArray(output.actions) || output.actions.length > 100 || typeof output.denied !== "boolean" ||
      !Array.isArray(output.logs) || output.logs.some(item => typeof item !== "string") || Buffer.byteLength(output.logs.join("\n")) > 16384 ||
      !output.changes || Array.isArray(output.changes) || typeof output.changes !== "object") throw new BadRequestException("回调输出无效");
    for (const { type, text } of output.actions) {
      if (!["ANNOUNCE", "BROADCAST", "NOTIFY", "ALERT"].includes(type) || (type === "NOTIFY" && leaving) ||
          typeof text !== "string" || !text.trim() || text.length > 255 || (type === "ANNOUNCE" && text.split("\n\n")[0].length > 60)) {
        throw new BadRequestException("回调动作无效");
      }
    }
  }
  private async managed(user: AuthUser, id: number) {
    const hook = await this.prisma.eventHook.findUnique({ where: { id } });
    if (!hook) throw new NotFoundException("回调不存在");
    await this.permissions.assertCanManageCommunity(user, hook.communityId);
    return hook;
  }
}
