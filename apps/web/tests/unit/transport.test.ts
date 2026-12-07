import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AuthSession, CommunityPageDraftState, CommunityViewerState, PageResult, Post, PublishedCommunityPage,
} from "@perfectly/contracts";
import { createMockTransport, UnhandledMockRequest } from "../../src/mocks/transport";
import { createRequest } from "../../src/services/transport";

function client() {
  const reported: Error[] = [];
  const mock = createMockTransport({ onUnhandled: (error) => reported.push(error) });
  let token = "";
  const request = createRequest(mock.send, {
    getToken: () => token,
    invalidate: (expired) => { if (expired === token) token = ""; },
  });
  const login = async (username: string, password = "demo12345") => {
    const session = await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password } });
    token = session.token;
    return session;
  };
  return { ...mock, request, login, reported, token: () => token };
}

test("public pagination and member writes are read back until reset", async () => {
  const mock = client();
  const { request } = mock;
  const page = await request<PageResult<Post>>({ path: "/posts?communityId=1&page=2&pageSize=20" });
  assert.equal(page.page, 2);
  assert.equal(page.pageSize, 20);
  assert.equal(page.total, 25);
  assert.equal(page.items.length, 5);
  const data = { communityId: 1, sectionId: 1, title: "测试标题", body: "测试正文" };
  await assert.rejects(request({ path: "/posts", method: "POST", auth: true, data }), { statusCode: 401 });
  await mock.login("newbie");
  await assert.rejects(request({ path: "/posts", method: "POST", auth: true, data }), { statusCode: 403 });
  const joined = await request<CommunityViewerState>({ path: "/communities/1/join", method: "POST", auth: true });
  assert.equal(joined.membership?.status, "APPROVED");
  assert.deepEqual(await request({ path: "/communities/1/me", auth: true }), joined);
  const pending = await request<CommunityViewerState>({ path: "/communities/2/join", method: "POST", auth: true });
  assert.equal(pending.joinRequest?.status, "PENDING");
  assert.deepEqual(await request({ path: "/communities/2/join", method: "POST", auth: true }), pending);
  const post = await request<Post>({ path: "/posts", method: "POST", auth: true, data });
  assert.deepEqual(await request({ path: `/posts/${post.id}` }), post);
  mock.reset();
  await assert.rejects(request({ path: `/posts/${post.id}` }), { statusCode: 404 });
  await assert.rejects(request({ path: "/auth/me", auth: true }), { statusCode: 401 });
  assert.equal(mock.token(), "");
});

test("credentials and late 401 cannot clear a newer session", async () => {
  const mock = client();
  const { request } = mock;
  const original = await mock.login("demo");
  await assert.rejects(mock.login("disabled"), { statusCode: 401, message: "账号当前不可用" });
  assert.equal(mock.token(), original.token);
  mock.enqueue({ method: "GET", path: "/auth/me", delayMs: 25, failure: { status: 401, message: "expired" } });
  const late = assert.rejects(request({ path: "/auth/me", auth: true }), { statusCode: 401 });
  const replacement = await mock.login("momo");
  await late;
  assert.equal(mock.token(), replacement.token);
  await request({ path: "/auth/logout", method: "POST", auth: true });
  await assert.rejects(request({ path: "/auth/me", auth: true }), { statusCode: 401 });
  assert.equal(mock.token(), "");
});

test("card drafts are isolated from published versions and permissions are scoped", async () => {
  const mock = client();
  const { request } = mock;
  const path = "/communities/1/pages/home";
  await mock.login("demo");
  await assert.rejects(request({ path: `${path}/draft`, auth: true }), { statusCode: 403 });
  await request({ path: "/communities/2/pages/home/draft", auth: true });
  await mock.login("momo");
  const original = await request<PublishedCommunityPage>({ path });
  const schema = structuredClone(original.schema);
  schema.cards[0].title = "草稿标题";
  await request({ path: `${path}/draft`, auth: true, method: "PUT", data: { schema } });
  assert.deepEqual(await request({ path }), original);
  const next = await request<CommunityPageDraftState>({
    path: `${path}/publish`, method: "POST", auth: true, data: { schema },
  });
  assert.equal(next.published?.versionNo, 2);
  assert.equal((await request<PublishedCommunityPage>({ path })).schema.cards[0].title, "草稿标题");
  const rollback = await request<CommunityPageDraftState>({
    path: `${path}/rollback`, method: "POST", auth: true, data: { versionId: next.versions[1].id },
  });
  assert.equal(rollback.published?.versionNo, 3);
  assert.deepEqual(rollback.published?.schema, original.schema);
});

test("fault scenarios are one-shot and unregistered requests fail closed", async () => {
  const mock = client();
  const { request } = mock;
  const path = "/posts?communityId=1&page=2";
  mock.enqueue({ method: "GET", path, failure: { status: 503, message: "测试故障" } });
  await assert.rejects(request({ path }), { statusCode: 503, code: 503, requestId: "mock-1", message: "测试故障" });
  const recovered = await request<PageResult<Post>>({ path });
  assert.equal(recovered.items.length, 5);
  for (const path of ["/unknown", "//api.example.test/posts", "https://api.example.test/posts"]) {
    await assert.rejects(request({ path }), UnhandledMockRequest);
  }
  assert.equal(mock.reported.length, 3);
  mock.enqueue({ method: "GET", path, delayMs: 20, failure: "timeout" });
  const delayed = assert.rejects(request({ path }), /模拟数据已重置/);
  mock.reset();
  await delayed;
});
