import type { CardInteraction, EventHook, HookAssistDraft, HookAssistInput, HookInput, HookLog } from "@perfectly/contracts";
import { catalog } from "@perfectly/contracts/hook-catalog";
import { cardInteractions, cardSources } from "../utils/community-cards";
import type { MockState } from "./fixtures";
import { body, canManage, requireCommunityContent, communityById, inputText, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

const root = /^\/communities\/(\d+)\/hooks/;
const route = (suffix = "") => new RegExp(`${root.source}${suffix}$`);
function managed(context: MockContext, id = positiveInt(context.params[1])) {
  const { state } = context;
  communityById(state, id);
  if (!canManage(state, id, sessionAccount(context).account.user)) throw new MockError(403, "没有此社区的管理权限");
  return (state.hooks ?? []).filter(hook => hook.communityId === id);
}
function existing(context: MockContext) {
  const item = context.state.hooks?.find(hook => hook.id === positiveInt(context.params[1]));
  if (!item) throw new MockError(404, "回调不存在");
  managed(context, item.communityId);
  return item;
}
function validate(input: HookInput) {
  const name = inputText(input.name, 40, "名称");
  if (!name || !catalog.some(item => item.event === input.event) || typeof input.script !== "string" || !input.script.trim()) throw new MockError(400, "请填写名称、事件和脚本");
  if (new TextEncoder().encode(input.script).length > 16384) throw new MockError(400, "脚本超过16KiB");
  if (input.script.includes("if (*)")) throw new MockError(400, "第1行第5列，条件表达式无效");
  return { name, script: input.script, event: input.event };
}
const mockNames = { "post.beforeView": "BEFORE_POST_VIEW", "post.viewed": "AFTER_POST_VIEW", "post.published": "AFTER_POST_PUBLISH", "comment.published": "AFTER_COMMENT" } as const;
// Only predefined interaction fixtures are simulated. Source never executes here.
export function dispatchHook(state: MockState, community: { id: number }, event: keyof typeof mockNames,
  payload: { user: { id: number } | null; post?: unknown; comment?: unknown }) {
  for (const hook of state.hooks ?? []) {
    if (hook.communityId !== community.id || hook.event !== mockNames[event] || !hook.enabled) continue;
    const denied = event === "post.beforeView" && hook.script.includes("return false");
    const log: HookLog = { id: state.nextId++, hookId: hook.id, hookName: hook.name, createdAt: new Date().toISOString(),
      info: { version: hook.version, event: hook.event, eventId: String(state.nextId++), userId: payload.user?.id ?? 0,
        durationMs: 1, status: denied ? "DENIED" : "SUCCESS", logs: ["模拟事件"] } };
    const entries = ((state.hookLogs ??= {})[hook.id] ??= []);
    entries.unshift(log);
    if (denied) return "本次操作未通过社区规则";
  }
  return null;
}
function assist(context: MockContext): HookAssistDraft {
  managed(context);
  const data = body<HookAssistInput>(context.request);
  const prompt = inputText(data.prompt, 1000, "生成要求");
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
  ["POST", /^\/communities\/(\d+)\/presence-ticket$/, context => {
    const id = positiveInt(context.params[1]);
    const user = sessionAccount(context).account.user;
    requireCommunityContent(context, id);
    const online = context.state.hooks?.some(hook => hook.enabled && hook.communityId === id && hook.event === "USER_ONLINE");
    return { ticket: "mock", expiresAt: new Date(Date.now() + 30000).toISOString(), welcome: online
      ? { id: String(context.state.nextId++), communityId: id, type: "community.broadcast", text: user.displayName + " 闪亮登场！" } : undefined };
  }],
  ["GET", /^\/hooks\/events$/, context => { sessionAccount(context); return catalog; }],
  ["GET", route(), context => managed(context)],
  ["POST", route("/assist"), assist],
  ["POST", route("/generate"), context => {
    managed(context);
    const { event, prompt } = body<{ event: string; prompt: string }>(context.request);
    const row = catalog.find(item => item.event === event);
    if (!row || !inputText(prompt, 500, "需求")) throw new MockError(400, "请输入需求");
    return { script: row.example, summary: row.timing, unsupported: [] };
  }],
  ["POST", route(), context => {
    managed(context);
    const hook: EventHook = { id: context.state.nextId++, communityId: positiveInt(context.params[1]), version: 1, enabled: false,
      ...validate(body(context.request)) };
    (context.state.hooks ??= []).push(hook);
    return hook;
  }],
  ["PATCH", /^\/hooks\/(\d+)$/, context => {
    const hook = existing(context);
    const data = body<HookInput & { enabled?: boolean; version: number }>(context.request);
    if (hook.version !== data.version) throw new MockError(409, "回调已更新，请重新加载");
    const update = data.enabled === undefined ? validate(data) : { enabled: data.enabled };
    const next = { ...hook, ...update };
    if (next.enabled && managed(context, hook.communityId).filter(item => item.id !== hook.id && item.enabled && item.event === next.event).length >= 8) throw new MockError(409, "同一事件最多启用8个回调");
    return Object.assign(hook, update, { version: hook.version + 1 });
  }],
  ["GET", /^\/hooks\/(\d+)\/runs$/, context => { const item = existing(context); return paginate(context.state.hookLogs?.[item.id] ?? [], context.query); }],
  ["DELETE", /^\/hooks\/(\d+)$/, context => {
    const hook = existing(context);
    if (hook.enabled || Number(context.query.get("version")) !== hook.version) throw new MockError(409, "请停用并确认回调版本");
    context.state.hooks = context.state.hooks?.filter(item => item.id !== hook.id);
    return null;
  }],
];
