import { BadRequestException } from "@nestjs/common";

export const hookEvents = ["USER_ONLINE", "BEFORE_POST_VIEW", "AFTER_POST_VIEW", "AFTER_POST_PUBLISH", "AFTER_COMMENT"] as const;
export type HookEvent = typeof hookEvents[number];

const communityFields = ["community.id", "community.name", "event.time", "actor.id", "actor.role"] as const;
const postFields = ["post.id", "post.authorId", "post.type"] as const;
const commentFields = ["comment.id", "comment.authorId"] as const;
export const contextFields = {
  USER_ONLINE: communityFields,
  BEFORE_POST_VIEW: [...communityFields, ...postFields],
  AFTER_POST_VIEW: [...communityFields, ...postFields],
  AFTER_POST_PUBLISH: [...communityFields, ...postFields],
  AFTER_COMMENT: [...communityFields, ...postFields, ...commentFields],
};
type Scalar = string | number | boolean | null;
type Condition = { field: string; op: "eq" | "ne" | "gt" | "lt" | "contains"; value: Scalar };
export type HookAction =
  | { type: "DENY" | "ANNOUNCE"; text: string }
  | { type: "INCREMENT"; fieldKey: string; amount: number };
export type HookProgram = { when: Condition[]; actions: HookAction[] };

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("回调配置必须为对象");
  return value as Record<string, unknown>;
}

export function validateProgram(event: HookEvent, input: unknown): HookProgram {
  const { when = [], actions } = record(input);
  if (!Array.isArray(when) || when.length > 8 || !Array.isArray(actions) || !actions.length || actions.length > 5) {
    throw new BadRequestException("回调最多包含 8 个条件和 1–5 个动作");
  }
  const conditions = when.map((entry): Condition => {
    const { field, op, value } = record(entry);
    if (typeof field !== "string" || !(contextFields[event] as readonly string[]).includes(field)) {
      throw new BadRequestException("回调不能读取该事件未开放的字段");
    }
    if (op !== "eq" && op !== "ne" && op !== "gt" && op !== "lt" && op !== "contains") {
      throw new BadRequestException("不支持的条件操作符");
    }
    if (value !== null && typeof value !== "boolean" && !(typeof value === "number" && Number.isFinite(value))
      && !(typeof value === "string" && value.length <= 255)) throw new BadRequestException("条件值必须是基础类型");
    if ((op === "gt" || op === "lt") && typeof value !== "number") throw new BadRequestException("数值比较需使用数字");
    if (op === "contains" && typeof value !== "string") throw new BadRequestException("包含比较需使用文本");
    return { field, op, value };
  });
  const tasks = actions.map((entry): HookAction => {
    const item = record(entry);
    if (item.type === "DENY" || item.type === "ANNOUNCE") {
      if (typeof item.text !== "string" || !item.text.trim() || item.text.length > 255) {
        throw new BadRequestException("回调动作须提供 1–255 字的文本");
      }
      if ((event === "BEFORE_POST_VIEW") !== (item.type === "DENY")) throw new BadRequestException("该动作不可用于当前事件");
      return { type: item.type, text: item.text.trim() };
    }
    if (item.type === "INCREMENT" && event !== "BEFORE_POST_VIEW" && typeof item.fieldKey === "string"
      && /^[a-z][a-z0-9_]{0,39}$/.test(item.fieldKey) && typeof item.amount === "number"
      && Number.isInteger(item.amount) && item.amount !== 0 && Math.abs(item.amount) <= 100) {
      return { type: item.type, fieldKey: item.fieldKey, amount: item.amount };
    }
    throw new BadRequestException("动作、字段标识或增量不合法");
  });
  return { when: conditions, actions: tasks };
}

export function runProgram(program: HookProgram, context: Record<string, Scalar>) {
  const matched = program.when.every(({ field, op, value }) => {
    const actual = context[field] ?? null;
    if (op === "eq") return actual === value;
    if (op === "ne") return actual !== value;
    if (op === "gt") return typeof actual === "number" && typeof value === "number" && actual > value;
    if (op === "lt") return typeof actual === "number" && typeof value === "number" && actual < value;
    return typeof actual === "string" && typeof value === "string" && actual.includes(value);
  });
  return matched ? program.actions : [];
}
