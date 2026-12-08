import type { CardIssue, CardSource, CommunityCard } from "@perfectly/contracts";

export const cardTypes = ["hero", "notice", "stats", "action", "data"] as const;
export const cardActions = ["publish-post", "join-community", "browse-posts"] as const;
export const cardAccents = ["forest", "ocean", "amber"] as const;
export const cardInteractions = {
  "browse-posts": "浏览帖子", "post-detail": "打开帖子详情", refresh: "刷新数据",
  filter: "筛选数据", "join-community": "提交加入申请",
};
export const cardSources: Record<CardSource, { label: string; fields: Record<string, string> }> = {
  community: { label: "社区资料", fields: { name: "名称", description: "简介", memberCount: "成员数", postCount: "帖子数" } },
  posts: { label: "公开帖子", fields: { title: "标题", author: "作者", createdAt: "发布时间" } },
  members: { label: "公开成员信息", fields: { name: "昵称" } },
  "custom-field": { label: "公开自定义字段", fields: { name: "昵称", value: "字段值" } },
  leaderboard: { label: "排行榜", fields: { name: "昵称", rank: "名次", value: "指标值" } },
};

export function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

const oneOf = (value: unknown, allowed: readonly string[]) => typeof value === "string" && allowed.includes(value);
const text = (value: unknown, max: number) => typeof value === "string" && [...value].length <= max;
const integer = (value: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= max;
const known = (value: unknown, record: object): value is string =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(record, value);

function issuesFor(value: unknown, path: string, keys: string[], issues: CardIssue[]) {
  const item = objectValue(value);
  if (!item) {
    issues.push({ path, message: "需要为对象" });
    return undefined;
  }
  for (const key of Object.keys(item)) {
    if (!keys.includes(key) && item[key] !== undefined) issues.push({ path: `${path}.${key}`, message: "不支持的属性" });
  }
  return item;
}

export function bindingIssues(value: unknown, path = "binding"): CardIssue[] {
  const issues: CardIssue[] = [];
  const binding = issuesFor(value, path, [
    "source", "resourceId", "titleField", "detailField", "sortBy", "direction", "filter", "pageSize", "visibility", "audience",
  ], issues);
  if (!binding) return issues;
  const invalid = (key: string, message: string) => issues.push({ path: `${path}.${key}`, message });
  if (known(binding.source, cardSources)) {
    const { fields } = cardSources[binding.source as CardSource];
    for (const key of ["titleField", "detailField", "sortBy"]) {
      if ((key === "titleField" || binding[key] !== undefined) && !known(binding[key], fields)) {
        invalid(key, "此数据源未公开该字段");
      }
    }
    if (["custom-field", "leaderboard"].includes(binding.source) ? !integer(binding.resourceId) : binding.resourceId !== undefined) {
      invalid("resourceId", "请选择当前社区的数据资源");
    }
  } else {
    invalid("source", "不支持的数据源");
  }
  if (!integer(binding.pageSize, 20)) invalid("pageSize", "每页需为 1 至 20 条");
  if (binding.filter !== undefined && !text(binding.filter, 80)) invalid("filter", "筛选词最多 80 字");
  if (binding.direction !== undefined && (!binding.sortBy || !oneOf(binding.direction, ["asc", "desc"]))) {
    invalid("direction", "请选择有效的排序字段和方向");
  }
  if (binding.visibility !== undefined && !oneOf(binding.visibility, ["always", "with-data"])) {
    invalid("visibility", "不支持的展示条件");
  }
  if (binding.audience !== undefined && !oneOf(binding.audience, ["public", "members"])) {
    invalid("audience", "不支持的可见范围");
  }
  return issues;
}

export function cardIssues(value: unknown, version: number, path: string): CardIssue[] {
  const issues: CardIssue[] = [];
  const keys = ["id", "type", "title", "body", "action", "enabled"];
  const card = issuesFor(value, path, version === 2 ? [...keys, "span", "binding", "interaction"] : keys, issues);
  if (!card) return issues;
  const invalid = (key: string, message: string) => issues.push({ path: `${path}.${key}`, message });
  if (typeof card.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(card.id)) invalid("id", "卡片标识无效");
  if (!oneOf(card.type, cardTypes) || (version !== 2 && card.type === "data")) invalid("type", "此版本不支持该卡片");
  if (!text(card.title, 60) || !(card.title as string).trim()) invalid("title", "标题需要 1 至 60 字");
  if (!text(card.body, 240)) invalid("body", "正文最多 240 字");
  if (card.enabled !== undefined && typeof card.enabled !== "boolean") invalid("enabled", "显示设置无效");
  if ((card.action != null || card.type === "action") && !oneOf(card.action, cardActions)) invalid("action", "不支持的动作");
  if (card.span !== undefined && !oneOf(card.span, ["cell", "full"])) invalid("span", "不支持的卡片宽度");
  if (card.type === "data") issues.push(...bindingIssues(card.binding, `${path}.binding`));
  else if (card.binding !== undefined) invalid("binding", "只有数据卡支持绑定");
  if (card.interaction !== undefined) {
    const source = objectValue(card.binding)?.source;
    if (card.type !== "data" || !known(card.interaction, cardInteractions) ||
        (card.interaction === "post-detail" && source !== "posts")) invalid("interaction", "此卡片不支持该动作");
  }
  return issues;
}

export function isRenderableCard(value: unknown, version: number): value is CommunityCard {
  return cardIssues(value, version, "card").length === 0;
}

export function schemaIssues(value: unknown): CardIssue[] {
  const issues: CardIssue[] = [];
  const schema = issuesFor(value, "schema", ["version", "theme", "cards", "layout"], issues);
  if (!schema) return issues;
  const version = schema.version;
  if (version !== 1 && version !== 2) return [...issues, { path: "version", message: "不支持的 Schema 版本" }];
  if (schema.layout !== undefined && (version !== 2 || !oneOf(schema.layout, ["grid", "stack"]))) {
    issues.push({ path: "layout", message: "不支持的布局" });
  }
  const theme = issuesFor(schema.theme, "theme", ["accent", "cardStyle", "backgroundFileId"], issues);
  if (theme) {
    if (!oneOf(theme.accent, cardAccents)) issues.push({ path: "theme.accent", message: "不支持的强调色" });
    if (theme.cardStyle !== undefined && !oneOf(theme.cardStyle, ["outlined", "tinted"])) {
      issues.push({ path: "theme.cardStyle", message: "不支持的卡片样式" });
    }
    if (theme.backgroundFileId !== undefined && !integer(theme.backgroundFileId)) {
      issues.push({ path: "theme.backgroundFileId", message: "背景图片标识无效" });
    }
  }
  if (!Array.isArray(schema.cards) || schema.cards.length < 1 || schema.cards.length > 8) {
    return [...issues, { path: "cards", message: "请设置 1 至 8 张卡片" }];
  }
  const ids = new Set<unknown>();
  schema.cards.forEach((card, index) => {
    const path = `cards.${index}`;
    issues.push(...cardIssues(card, version, path));
    const id = objectValue(card)?.id;
    if (ids.has(id)) issues.push({ path: `${path}.id`, message: "卡片标识重复" });
    if (id !== undefined) ids.add(id);
  });
  return issues;
}
