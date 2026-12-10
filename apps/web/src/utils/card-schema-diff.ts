import type { CardSchemaChange, CommunityPageSchema } from "@perfectly/contracts";

export const cardPageLabels = { home: "社区首页", announcements: "社区公告页" } as const;

export function cardSchemaDiff(before: CommunityPageSchema, after: CommunityPageSchema): CardSchemaChange[] {
  const changes: CardSchemaChange[] = [];
  const change = (path: string, label: string, oldValue: unknown, newValue: unknown) => {
    const previous = JSON.stringify(oldValue);
    const next = JSON.stringify(newValue);
    if (previous !== next) changes.push({ path, label, kind: previous === undefined ? "added"
      : next === undefined ? "removed" : "changed", before: previous, after: next });
  };
  change("version", "Schema 版本", before.version, after.version);
  change("layout", "页面布局", before.layout ?? "grid", after.layout ?? "grid");
  change("theme.accent", "强调色", before.theme.accent, after.theme.accent);
  change("theme.cardStyle", "卡片样式", before.theme.cardStyle, after.theme.cardStyle);
  change("theme.backgroundFileId", "背景图片", before.theme.backgroundFileId, after.theme.backgroundFileId);
  const oldCards = new Map(before.cards.map((card, index) => [card.id, { card, index }]));
  for (const [index, card] of after.cards.entries()) {
    const path = `cards.${card.id}`;
    const previous = oldCards.get(card.id);
    oldCards.delete(card.id);
    if (!previous) {
      change(path, `新增「${card.title}」`, undefined, card);
      continue;
    }
    change(`${path}.position`, `「${card.title}」的位置`, previous.index + 1, index + 1);
    const labels = { type: "类型", title: "标题", body: "说明", action: "动作", enabled: "启用",
      span: "宽度", binding: "数据绑定", interaction: "数据卡动作" } as const;
    for (const key of Object.keys(labels) as Array<keyof typeof labels>) {
      change(`${path}.${key}`, `「${card.title}」的${labels[key]}`, previous.card[key], card[key]);
    }
  }
  for (const { card } of oldCards.values()) change(`cards.${card.id}`, `移除「${card.title}」`, card, undefined);
  return changes;
}
