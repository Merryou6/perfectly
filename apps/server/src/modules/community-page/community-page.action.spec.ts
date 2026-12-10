import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthUser } from "../auth/current-user.decorator";
import { CommunityPageService } from "./community-page.service";
import { CardResourcesService } from "./card-resources.service";

const user = { sub: 1, username: "manager", role: "USER", sessionId: "session" } as AuthUser;
const card = { id: "card", type: "action", title: "动作", body: "", action: "browse-posts", binding: { source: "posts" } };

function fixture(modelAction: object, denyScope = false) {
  let prompts = 0;
  let writes = 0;
  const prisma = {
    $transaction() { writes++; throw new Error("suggestion must not write"); },
    customField: { findMany: async () => [] },
    leaderboard: { findMany: async () => [] },
    section: { findMany: async () => [{ id: 12, name: "合法分区" }], count: async () => 0 },
    post: { findMany: async () => [{ id: 6, title: "公开帖子", sectionId: 12 }], count: async () => 0 },
  };
  const permission = { assertCanManageCommunity: async () => { if (denyScope) throw new Error("out of scope"); } };
  const resources = new CardResourcesService(prisma as never, permission as never, {} as never);
  const service = new CommunityPageService(prisma as never, permission as never, resources, {
    async generate(kind: string, _instruction: string, input: { purpose: string }) {
      prompts++;
      assert.equal(kind, "CARDS");
      assert.equal(input.purpose, "card-action");
      return { summary: "测试说明", unsupported: [], ...modelAction };
    },
    metadata: () => ({ provider: "fixture", modelName: "fixture" }),
  } as never);
  return { service, calls: () => ({ prompts, writes }) };
}

test("card action suggestion validates supported actions without writing or executing", async () => {
  const qa = fixture({ action: "refresh" });
  const suggestion = await qa.service.suggestAction(7, "home", user, card, "刷新此卡片");
  assert.equal(suggestion.status, "DRAFT");
  assert.equal(suggestion.action, "refresh");
  assert.equal(card.action, "browse-posts");
  assert.deepEqual(qa.calls(), { prompts: 1, writes: 0 });
});

test("card action suggestion rejects out-of-scope managers and model-selected post IDs", async () => {
  const forbidden = fixture({ action: "refresh" }, true);
  await assert.rejects(forbidden.service.suggestAction(7, "home", user, card, "刷新此卡片"), /out of scope/);
  assert.deepEqual(forbidden.calls(), { prompts: 0, writes: 0 });
  const outsidePost = fixture({ action: "view-post", actionParams: { postId: 111 } });
  await assert.rejects(outsidePost.service.suggestAction(7, "home", user, card, "打开指定帖子"), /不属于当前社区的帖子/);
  assert.deepEqual(outsidePost.calls(), { prompts: 1, writes: 0 });
});
