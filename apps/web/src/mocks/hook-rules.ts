import type {
  HookEventDefinition, HookEventType, HookIssue, HookOperation, HookRun, HookSample,
} from "@perfectly/contracts";

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

const generalFields = ["community.id", "community.name", "user.id", "user.displayName", "occurredAt"];
const postFields = ["post.id", "post.title"];
const events: Record<HookEventType, { label: string; timing: string; fields: string[] }> = {
  "member.online": { label: "成员上线", timing: "已通过的社区成员登录成功后", fields: [] },
  "post.beforeView": { label: "进入帖子前", timing: "帖子通过公开权限检查后、返回正文前", fields: postFields },
  "post.viewed": { label: "进入帖子后", timing: "成功读取公开帖子详情后", fields: postFields },
  "post.published": { label: "帖子已发布", timing: "新帖首次公开后", fields: postFields },
  "comment.published": { label: "评论已发布", timing: "评论首次公开后", fields: [...postFields, "comment.id"] },
};

export function hookDefinitions(community: HookSample["community"]): HookEventDefinition[] {
  return (Object.entries(events) as Array<[HookEventType, typeof events[HookEventType]]>).map(([type, definition]) => {
    const blocking = type === "post.beforeView";
    return {
      type, label: definition.label, timing: definition.timing, blocking,
      fields: [...generalFields, ...definition.fields], operations: blocking ? ["log", "allow", "deny"] : ["log", "notify"],
      sample: {
        community, occurredAt: new Date().toISOString(),
        user: { id: 1, displayName: "示例用户" },
        ...(definition.fields.includes("post.id") ? { post: { id: 25, title: "示例帖子" } } : {}),
        ...(type === "comment.published" ? { comment: { id: 1 } } : {}),
      },
    };
  });
}

type Command = {
  operation: HookOperation;
  text?: string;
  match?: { field: string; value: string };
  line: number;
};

const fieldPattern = /\{\{\s*([\w.]+)\s*\}\}/g;
const validId = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function parse(definition: HookEventDefinition, script: string) {
  const commands: Command[] = [];
  const issues: HookIssue[] = [];
  if (!script.trim() || [...script].length > 4000) {
    return { commands, issues: [{ code: "LIMIT", line: 1, message: "脚本需要 1 至 4000 字" }] satisfies HookIssue[] };
  }
  for (const [index, raw] of script.split(/\r?\n/).entries()) {
    const text = raw.trim();
    const line = index + 1;
    const issue = (code: HookIssue["code"], message: string) => issues.push({ code, line, message });
    if (!text || text.startsWith("#")) continue;
    if (commands.length >= 20) { issue("LIMIT", "最多 20 条指令"); break; }
    const match = /^if\s+([\w.]+)\s*=\s*([\w.-]+)\s*:\s*(.+)$/.exec(text);
    const statement = match?.[3] ?? text;
    const result = /^(log|notify|allow|deny)(?:\s+(.+))?$/.exec(statement);
    if (!result) {
      issue(/^return\b/.test(statement) ? "RETURN" : "SYNTAX", "请使用文档中的指令格式");
      continue;
    }
    const operation = result[1] as HookOperation;
    const value = result[2];
    if (!definition.operations.includes(operation)) {
      issue(operation === "allow" || operation === "deny" ? "RETURN" : "OPERATION", "此事件不开放该指令");
      continue;
    }
    if (operation === "allow" ? value !== undefined : !value || [...value].length > 240 || /\{\{|\}\}/.test(value.replace(fieldPattern, ""))) {
      issue(operation === "allow" || operation === "deny" ? "RETURN" : "SYNTAX", "指令参数格式无效");
      continue;
    }
    const references = [...(value?.matchAll(fieldPattern) ?? [])].map((entry) => entry[1]);
    if (match) references.push(match[1]);
    const unknown = references.find((key) => !definition.fields.includes(key));
    if (unknown) { issue("PARAMETER", `没有公开参数 ${unknown}`); continue; }
    commands.push({ operation, text: value, line, match: match ? { field: match[1], value: match[2] } : undefined });
  }
  if (!commands.length && !issues.length) issues.push({ code: "SYNTAX", line: 1, message: "请输入一条指令" });
  return { commands, issues };
}

export function validateHookScript(definition: HookEventDefinition, script: string) {
  return parse(definition, script).issues;
}

export function validSample(value: unknown, definition: HookEventDefinition): value is HookSample {
  const sample = objectValue(value);
  const community = objectValue(sample?.community);
  const user = objectValue(sample?.user);
  const post = objectValue(sample?.post);
  const comment = objectValue(sample?.comment);
  return Boolean(sample && community?.id === definition.sample.community.id && typeof community?.name === "string" &&
    typeof sample.occurredAt === "string" && Number.isFinite(Date.parse(sample.occurredAt)) &&
    (sample.user === null || (validId(user?.id) && typeof user?.displayName === "string")) &&
    (!definition.sample.post || (validId(post?.id) && (post?.title === null || typeof post?.title === "string"))) &&
    (!definition.sample.comment || validId(comment?.id)));
}

export function runHook(
  definition: HookEventDefinition, script: string, sample: HookSample, timeoutMs: number,
  deliver?: (message: string) => void,
): HookRun {
  const { commands, issues } = parse(definition, script);
  const initial = { durationMs: 0, decision: null, output: [], issues };
  if (issues.length) return { ...initial, status: "INVALID" };
  if (!validSample(sample, definition)) {
    return { ...initial, status: "INVALID", issues: [{ code: "PARAMETER", line: 1, message: "样例参数缺失或超出当前社区" }] };
  }
  if (commands.length * 5 > timeoutMs) return { ...initial, durationMs: timeoutMs, status: "TIMEOUT", message: "回调执行超时" };
  const fields = {
    "community.id": sample.community.id, "community.name": sample.community.name,
    "user.id": sample.user?.id ?? null, "user.displayName": sample.user?.displayName ?? null,
    "post.id": sample.post?.id, "post.title": sample.post?.title, "comment.id": sample.comment?.id,
    occurredAt: sample.occurredAt,
  };
  const field = (key: string) => fields[key as keyof typeof fields];
  const output: string[] = [];
  const notifications: string[] = [];
  let decision: HookRun["decision"] = null;
  let message: string | undefined;
  let durationMs = 0;
  for (const command of commands) {
    durationMs += 5;
    if (command.match && String(field(command.match.field)) !== command.match.value) continue;
    const text = command.text?.replace(fieldPattern, (_, key: string) => String(field(key) ?? "")) ?? "";
    if (command.operation === "log") output.push(text);
    if (command.operation === "notify") {
      if (!sample.user) return { status: "FAILED", durationMs, decision: null, output, message: "通知操作失败",
        issues: [{ code: "OPERATION", line: command.line, message: "当前事件没有可通知的用户" }] };
      notifications.push(text);
      output.push(`通知 · ${text}`);
    }
    if (command.operation === "allow" || command.operation === "deny") {
      decision = command.operation === "allow" ? "ALLOW" : "DENY";
      message = text || undefined;
      break;
    }
  }
  for (const text of notifications) deliver?.(text);
  return { status: "SUCCESS", durationMs, decision, message, output, issues: [] };
}
