import type {
  CardInteraction, EventHook, HookAssistDraft, HookAssistInput, HookEventType, HookInput, HookLog, HookRun, HookSample,
} from "@perfectly/contracts";
import { cardInteractions, cardSources } from "../utils/community-cards";
import type { MockState } from "./fixtures";
import { hookDefinitions, runHook, validateHookScript } from "./hook-rules";
import { notify } from "./notification-events";
import {
  body, canManage, communityById, inputText, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute,
} from "./router";

const root = /^\/communities\/(\d+)\/hooks/;
const route = (suffix = "") => new RegExp(`${root.source}${suffix}$`);
const operationPurpose = { deny: "按条件拒绝帖子访问", allow: "返回允许结果", log: "记录事件", notify: "向事件用户发送通知" };

function managed(context: MockContext) {
  const { state } = context;
  const { id, name } = communityById(state, positiveInt(context.params[1]));
  const { user } = sessionAccount(context).account;
  if (!canManage(state, id, user)) throw new MockError(403, "没有此社区的管理权限");
  const definitions = hookDefinitions({ id, name });
  return { state, communityId: id, definitions, hooks: (state.hooks ?? []).filter((hook) => hook.communityId === id) };
}

function definitionFor(definitions: ReturnType<typeof hookDefinitions>, type: unknown) {
  const definition = definitions.find(({ type: item }) => item === type);
  if (!definition) throw new MockError(422, "不支持的回调事件");
  return definition;
}

function parseInput(definitions: ReturnType<typeof hookDefinitions>, value: HookInput) {
  if (!value || typeof value !== "object") throw new MockError(400, "回调格式无效");
  const name = inputText(value.name, 60, "回调名称");
  if (typeof value.script !== "string") throw new MockError(400, "缺少脚本文本");
  const timeoutMs = value.timeoutMs ?? 3000;
  if (!name || typeof timeoutMs !== "number" || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3000) {
    throw new MockError(422, "请填写名称和 1 至 3000 ms 的超时");
  }
  const definition = definitionFor(definitions, value.eventType);
  return { definition, input: { name, script: value.script, timeoutMs, eventType: definition.type },
    issues: validateHookScript(definition, value.script) };
}

function requireValid(issues: ReturnType<typeof validateHookScript>) {
  const issue = issues[0];
  if (issue) throw new MockError(422, `第 ${issue.line} 行 · ${issue.message}`);
}

function hookById(hooks: EventHook[], value: unknown) {
  const id = positiveInt(value);
  const hook = hooks.find((item) => item.id === id);
  if (!hook) throw new MockError(404, "本社区没有此回调");
  return hook;
}

function matchVersion(hook: EventHook, value: unknown) {
  if (positiveInt(value) !== hook.version) throw new MockError(409, "回调版本已更新，请重新加载");
}

function record(
  state: MockState, communityId: number, eventId: number, input: HookInput, result: HookRun,
  source: HookLog["source"], hook?: EventHook,
) {
  const entry: HookLog = {
    ...result, id: state.nextId++, eventId, hookId: hook?.id ?? null, hookName: input.name,
    version: hook?.version ?? null, eventType: input.eventType, source, occurredAt: new Date().toISOString(),
  };
  const logs = (state.hookLogs ??= {});
  (logs[communityId] ??= []).unshift(entry);
  logs[communityId].splice(200);
  return entry;
}

export function dispatchHook(
  state: MockState, community: HookSample["community"], event: HookEventType,
  payload: Omit<HookSample, "community" | "occurredAt">,
) {
  const hooks = (state.hooks ?? []).filter((hook) => hook.communityId === community.id && hook.eventType === event && hook.enabled)
    .sort((a, b) => b.version - a.version || b.id - a.id);
  if (!hooks.length) return null;
  const eventId = state.nextId++;
  const definition = definitionFor(hookDefinitions(community), event);
  const sample = { ...payload, community, occurredAt: new Date().toISOString() };
  for (const hook of hooks) {
    let result: HookRun;
    try {
      result = runHook(definition, hook.script, sample, hook.timeoutMs, (message) => {
        if (!payload.user) return;
        notify(state, payload.user.id, { kind: "COMMUNITY_HOOK", title: hook.name, message,
          target: { type: "COMMUNITY", communityId: community.id } });
      });
    } catch {
      result = { status: "FAILED", decision: null, durationMs: 0, output: [], issues: [], message: "回调调用失败" };
    }
    record(state, community.id, eventId, hook, result, "EVENT", hook);
    if (result.status === "SUCCESS" && result.decision === "DENY") return result.message || "社区暂时限制了此帖子访问";
  }
  return null;
}

function assist(context: MockContext): HookAssistDraft {
  const { definitions } = managed(context);
  const data = body<HookAssistInput>(context.request);
  const prompt = inputText(data.prompt, 1000, "生成要求");
  if (!prompt || /跨社区|私有|任意|外部|权限绕过|文件系统|密钥|网络请求/i.test(prompt)) {
    throw new MockError(422, "需求超出当前事件或数据源的开放能力");
  }
  if (data.kind === "hook") {
    const definition = definitionFor(definitions, data.eventType);
    if (!/拒绝|禁止|限制访问|允许|放行|通知|欢迎|记录|日志/.test(prompt)) {
      throw new MockError(422, "请描述记录、通知或访问结果");
    }
    if (/拒绝|禁止|限制访问|允许|放行/.test(prompt) && !definition.blocking) {
      throw new MockError(422, "只有进入帖子前事件支持返回访问结果");
    }
    if (/通知|欢迎/.test(prompt) && !definition.operations.includes("notify")) throw new MockError(422, "此事件不支持发送通知");
    const match = /帖子\s*(\d+)/.exec(prompt)?.[1];
    const condition = match && definition.fields.includes("post.id") ? `if post.id = ${match}: ` : "";
    const operation = /拒绝|禁止|限制访问/.test(prompt) ? "deny"
      : /允许|放行/.test(prompt) && definition.blocking ? "allow"
      : /通知|欢迎/.test(prompt) && definition.operations.includes("notify") ? "notify" : "log";
    const template = definition.fields.includes("post.id") ? "{{post.id}}" : "{{user.displayName}}";
    const text = operation === "allow" ? "" : operation === "deny" ? " 社区暂时限制了此帖子访问" : ` 已处理 ${template}`;
    return { kind: "hook", script: `${condition}${operation}${text}`, purpose: operationPurpose[operation],
      parameters: [...new Set([...(condition ? ["post.id"] : []), ...(["log", "notify"].includes(operation)
        ? [template.slice(2, -2)] : [])])], permission: "当前社区管理员可配置",
      impact: operation === "deny" ? "命中规则时拒绝打开帖子" : "只处理当前社区的匹配事件" };
  }
  if (data.kind !== "card-action" || !Object.prototype.hasOwnProperty.call(cardSources, data.source)) {
    throw new MockError(422, "无效的生成目标");
  }
  const action: CardInteraction | undefined = /筛选|过滤/.test(prompt) ? "filter" : /刷新|重新加载/.test(prompt) ? "refresh"
    : /帖子详情|打开帖子/.test(prompt) ? "post-detail" : /加入|申请/.test(prompt) ? "join-community"
    : /浏览帖子|跳转/.test(prompt) ? "browse-posts" : undefined;
  if (!action || (action === "post-detail" && data.source !== "posts")) throw new MockError(422, "此数据源不支持所请求的动作");
  return { kind: "card-action", action, purpose: cardInteractions[action], parameters: action === "post-detail" ? ["公开帖子 ID"] : [],
    permission: "读取当前社区公开数据，提交时由业务接口重新鉴权",
    impact: action === "join-community" ? "访客确认身份后可提交本社区加入申请" : "只改变当前页面的显示或导航" };
}

export const eventHookRoutes: MockRoute[] = [
  ["GET", route("/events"), (context) => managed(context).definitions],
  ["GET", route(), (context) => managed(context).hooks],
  ["GET", route("/logs"), (context) => {
    const { state, communityId } = managed(context);
    const { query } = context;
    const id = query.has("hookId") ? positiveInt(query.get("hookId")) : null;
    const status = query.get("status");
    if (status && !["SUCCESS", "INVALID", "FAILED", "TIMEOUT"].includes(status)) throw new MockError(400, "日志状态无效");
    return paginate((state.hookLogs?.[communityId] ?? []).filter((row) =>
      (!id || row.hookId === id) && (!status || status === row.status)), query);
  }],
  ["POST", route("/validate"), (context) => {
    const { definitions } = managed(context);
    const { eventType, script } = body<Pick<HookInput, "eventType" | "script">>(context.request);
    if (typeof script !== "string") throw new MockError(400, "缺少脚本文本");
    return validateHookScript(definitionFor(definitions, eventType), script);
  }],
  ["POST", route("/test"), (context) => {
    const { state, communityId, definitions, hooks } = managed(context);
    const { input: value, sample, hookId } = body<{ input: HookInput; sample: HookSample; hookId?: number }>(context.request);
    const hook = hookId === undefined ? undefined : hookById(hooks, hookId);
    const { definition, input } = parseInput(definitions, value);
    return record(state, communityId, state.nextId++, input, runHook(definition, input.script, sample, input.timeoutMs), "TEST", hook);
  }],
  ["POST", route("/assist"), assist],
  ["POST", route(), (context): EventHook => {
    const { state, communityId, definitions } = managed(context);
    const { input, issues } = parseInput(definitions, body(context.request));
    requireValid(issues);
    const hook = { ...input, id: state.nextId++, communityId, version: 1, enabled: false, updatedAt: new Date().toISOString() };
    (state.hooks ??= []).push(hook);
    return hook;
  }],
  ["PATCH", route("/(\\d+)"), (context) => {
    const { definitions, hooks } = managed(context);
    const hook = hookById(hooks, context.params[2]);
    const value = body<HookInput & { version: number }>(context.request);
    matchVersion(hook, value.version);
    const { input, issues } = parseInput(definitions, value);
    requireValid(issues);
    return Object.assign(hook, input, { enabled: false, version: hook.version + 1, updatedAt: new Date().toISOString() });
  }],
  ["PUT", route("/(\\d+)/enabled"), (context) => {
    const { definitions, hooks } = managed(context);
    const hook = hookById(hooks, context.params[2]);
    const { version, enabled } = body<{ version: number; enabled: boolean }>(context.request);
    matchVersion(hook, version);
    if (typeof enabled !== "boolean") throw new MockError(400, "需要启用状态");
    if (enabled) requireValid(validateHookScript(definitionFor(definitions, hook.eventType), hook.script));
    return Object.assign(hook, { enabled, updatedAt: new Date().toISOString() });
  }],
  ["DELETE", route("/(\\d+)"), (context) => {
    const { state, hooks } = managed(context);
    const hook = hookById(hooks, context.params[2]);
    matchVersion(hook, context.query.get("version"));
    if (hook.enabled) throw new MockError(409, "请停用回调后再删除");
    state.hooks = state.hooks?.filter(({ id }) => id !== hook.id);
    return null;
  }],
];
