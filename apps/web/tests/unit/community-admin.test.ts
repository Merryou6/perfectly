import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthSession, CommunityAdminDetail, CommunityDetail, CommunityViewerState, Post, SaveSectionInput } from "@perfectly/contracts";
import { createFixtures } from "../../src/mocks/fixtures";
import { createMockTransport } from "../../src/mocks/transport";
import { createRequest } from "../../src/services/transport";

test("community admin isolates membership, schedules rules, and preserves historical tags and posts", async () => {
  const state = createFixtures();
  const mock = createMockTransport({ initialState: state });
  let token = "";
  const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
  const login = async (username: string) => {
    token = (await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password: "demo12345" } })).token;
  };
  const manage = "/management/communities";
  const read = <T>(path: string) => request<T>({ path, auth: true });
  const write = <T>(method: "POST" | "PATCH" | "PUT", path: string, data: object) => request<T>({ method, path, auth: true, data });
  await assert.rejects(read(`${manage}/1`), { statusCode: 401 });
  await login("momo");
  await assert.rejects(read(`${manage}/2`), { statusCode: 403 });
  await assert.rejects(write("PATCH", `${manage}/2/members/1`, { action: "REMOVE", reason: "不能跨社区" }), { statusCode: 403 });
  await login("demo");
  const review = `${manage}/2/join-requests/201/review`;
  await write("POST", review, { decision: "APPROVE", reason: "符合规则" });
  await assert.rejects(write("POST", review, { decision: "REJECT", reason: "重复审批" }), { statusCode: 409 });
  await login("pending");
  assert.equal((await read<CommunityViewerState>("/communities/2/me")).membership?.status, "APPROVED");
  await login("demo");
  await write("PATCH", `${manage}/2/members/5`, { action: "RESTRICT", reason: "检查社区限制" });
  await login("pending");
  await assert.rejects(write("POST", "/posts", { communityId: 2, sectionId: 3, body: "普通帖子" }), { statusCode: 403 });
  await login("demo");
  await write("PATCH", `${manage}/2/members/5`, { action: "REMOVE", reason: "成员移出" });
  await login("pending");
  assert.equal((await read<CommunityViewerState>("/communities/2/me")).membership?.exitReason, "REMOVED");

  await login("momo");
  const section: SaveSectionInput = {
    name: "随手分享", description: "新的说明", sortOrder: 3, status: "NORMAL",
    rules: { guidelines: ["提交观察记录"], requiresTitle: true, requiresBody: false, reviewRequired: false, allowedTypes: ["NORMAL"] },
    effectiveAt: new Date(Date.now() + 3600000).toISOString(),
  };
  await assert.rejects(write("PUT", `${manage}/1/sections/3`, section), { statusCode: 404 });
  await write("PUT", `${manage}/1/sections/1`, section);
  assert.deepEqual((await read<CommunityDetail>("/communities/1")).sections.map(({ id }) => id), [2, 1]);
  await write("POST", "/posts", { communityId: 1, sectionId: 1, body: "规则生效前" });

  state.scheduledRules![1].effectiveAt = "2020-01-01T00:00:00.000Z";
  await assert.rejects(write("POST", "/posts", { communityId: 1, sectionId: 1, body: "规则生效后" }), { statusCode: 422 });
  await write("PUT", `${manage}/1/sections/1`, { ...section, status: "ARCHIVED", effectiveAt: null });
  assert.equal((await read<CommunityDetail>("/communities/1")).sections.some(({ id }) => id === 1), false);
  assert.equal((await read<Post>("/posts/25")).section.status, "ARCHIVED");

  await write("PUT", `${manage}/1/tags/2`, { name: "步行笔记", status: "DISABLED" });
  assert.equal((await read<Post>("/posts/25")).tags?.find(({ id }) => id === 2)?.name, "步行笔记");
  await assert.rejects(write("POST", `${manage}/1/tags/2/merge`, { targetId: 8 }), { statusCode: 404 });
  const merged = await write<CommunityAdminDetail>("POST", `${manage}/1/tags/2/merge`, { targetId: 1 });
  assert.equal(merged.tags.find(({ id }) => id === 2)?.mergedIntoId, 1);
  assert.deepEqual((await read<Post>("/posts/25")).tags?.map(({ id }) => id), [1]);
});

test("new publishing requirements round-trip in mock and reject missing attachments or tags", async () => {
  const mock = createMockTransport({ initialState: createFixtures() });
  let token = "";
  const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
  token = (await request<AuthSession>({ path: "/auth/login", method: "POST",
    data: { username: "momo", password: "demo12345" } })).token;
  const define = (requiredFields: string[]) => request({
    path: "/management/communities/1/sections/1", auth: true, method: "PUT",
    data: { name: "规则验收", description: "", sortOrder: 1, status: "NORMAL", effectiveAt: null,
      rules: { guidelines: [], allowedTypes: ["NORMAL"], requiresTitle: false, requiresBody: false, reviewRequired: false, requiredFields } } satisfies SaveSectionInput,
  });
  const publish = (tagIds?: number[]) => request<Post>({
    path: "/posts", auth: true, method: "POST", data: { communityId: 1, sectionId: 1, body: "已有正文", tagIds },
  });
  await define(["attachments"]);
  const community = await request<CommunityDetail>({ path: "/communities/1", auth: true });
  assert.deepEqual(community.sections.find(({ id }) => id === 1)?.postingRules?.requiredFields, ["attachments"]);
  await assert.rejects(publish(), { statusCode: 422 });
  await define(["tags"]);
  await assert.rejects(publish(), { statusCode: 422 });
  const accepted = await publish([1]);
  assert.equal(accepted.tags?.[0]?.id, 1);
});
