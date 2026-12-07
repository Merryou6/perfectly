import type { CommunityCard, CommunityPageSchema } from "@perfectly/contracts";

export const cardTypes = ["hero", "notice", "stats", "action"] as const;
export const cardActions = ["publish-post", "join-community", "browse-posts"] as const;
export const cardAccents = ["forest", "ocean", "amber"] as const;

export function isRenderableCard(card: CommunityCard | null): card is CommunityCard {
  return card !== null && typeof card === "object" &&
    /^[a-z0-9][a-z0-9-]{0,31}$/.test(card.id) && typeof card.id === "string" &&
    cardTypes.includes(card.type) && typeof card.title === "string" && Boolean(card.title.trim()) &&
    card.title.length <= 60 && typeof card.body === "string" && card.body.length <= 240 &&
    (card.enabled === undefined || typeof card.enabled === "boolean") &&
    (card.type !== "action" || (card.action !== null && cardActions.includes(card.action)));
}

export function cardValidationError(schema: CommunityPageSchema) {
  if (schema.cards.length < 1 || schema.cards.length > 8) return "请设置 1 至 8 张卡片";
  const ids = new Set<string>();
  for (const [index, card] of schema.cards.entries()) {
    if (!isRenderableCard(card) || ids.has(card.id)) return `请检查第 ${index + 1} 张卡片的标题、正文和动作`;
    ids.add(card.id);
  }
  return "";
}
