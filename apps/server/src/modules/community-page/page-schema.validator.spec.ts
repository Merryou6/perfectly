import assert from "node:assert/strict";
import { test } from "node:test";
import type { BackendCommunityCard } from "@perfectly/contracts";
import { validateCommunityPageSchema } from "./page-schema.validator";

const schema = (card: Partial<BackendCommunityCard>) => ({
  version: 1, theme: { accent: "forest" }, layout: { type: "grid", columns: 3 },
  cards: [{ id: "recent-posts", type: "stats", title: "最近帖子", body: "", action: null, ...card }],
});

test("preserves scoped post filters and disabled status from historical schema", () => {
  const result = validateCommunityPageSchema(schema({ enabled: false, binding: {
    source: "posts", sectionId: 1, query: "  胶片  ", fields: ["title", "section"], limit: 3, order: "newest",
  } }));
  assert.equal(result.cards[0]?.enabled, false);
  assert.equal(result.cards[0]?.binding?.query, "胶片");
  assert.deepEqual(result.layout, { type: "grid", columns: 3 });
});

test("rejects filters on unrelated data, unsupported fields and actions without their scope parameter", () => {
  assert.throws(() => validateCommunityPageSchema(schema({ binding: { source: "members", query: "胶片" } })), /cards\[0\].binding.*关键词/);
  assert.throws(() => validateCommunityPageSchema(schema({ binding: { source: "posts", fields: ["privateValue"] } })), /cards\[0\].binding.*未开放/);
  assert.throws(() => validateCommunityPageSchema(schema({ type: "action", action: "filter-posts" })), /指定分区/);
  assert.throws(() => validateCommunityPageSchema(schema({ binding: { source: "posts", query: "界".repeat(81) } })), /query.*80/);
});
