import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type {
  AuthSession, CommunityPageDraftState, CommunitySummary, CommunityViewerState, PageResult, Post, PublishedCommunityPage, UploadResult, User,
} from "@perfectly/contracts";
import { createMockTransport, UnhandledMockRequest } from "../../src/mocks/transport";
import { createRequest } from "../../src/services/transport";
import { hasNextPage, mergePages } from "../../src/utils/pagination";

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

test("uploaded bytes are private until referenced, cancellation prevents writes, and reset deletes media", async () => {
  const mock = client();
  const bytes = readFileSync(path.resolve(__dirname, "../fixtures/sample-image.png"));
  const data = new FormData();
  data.set("purpose", "POST");
  data.set("file", new File([new Uint8Array(bytes)], "sample.png", { type: "image/png" }));
  const upload = { path: "/files", method: "POST", data, auth: true } as const;
  await assert.rejects(mock.request(upload), { statusCode: 401 });
  await mock.login("demo");
  const controller = new AbortController();
  const stopped = assert.rejects(mock.request({
    ...upload, signal: controller.signal, onProgress: () => controller.abort(),
  }), { name: "AbortError" });
  await stopped;
  const uploaded = await mock.request<UploadResult>(upload);
  assert.equal(uploaded.file.size, bytes.length);
  assert.equal("storageKey" in uploaded.file, false);
  const content = `/files/${uploaded.file.id}/content?variant=original`;
  await assert.rejects(mock.request({ path: content }), { statusCode: 403 });
  assert.deepEqual(Buffer.from(await (await mock.request<Blob>({ path: content, auth: true })).arrayBuffer()), bytes);

  const attachments = [{ fileId: uploaded.file.id, altText: "样本" }];
  const post = { path: "/posts", method: "POST", auth: true, data: { body: "", communityId: 1, sectionId: 1, attachments } } as const;
  await mock.login("momo");
  await assert.rejects(mock.request(post), { statusCode: 403 });
  await mock.login("demo");
  const published = await mock.request<Post>(post);
  assert.equal(published.attachments?.[0].altText, "样本");
  assert.equal((await mock.request<Blob>({ path: content })).size, bytes.length);
  await mock.request({ path: `/posts/${published.id}`, method: "PATCH", auth: true, data: { body: "保留正文", attachments: [] } });
  await assert.rejects(mock.request({ path: content }), { statusCode: 403 });
  await mock.reset();
  await assert.rejects(mock.request({ path: content }), { statusCode: 404 });
});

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

test("community pages are independent of post pages and merge by id", async () => {
  const { request } = client();
  const first = await request<PageResult<CommunitySummary>>({ path: "/communities?page=1&pageSize=4" });
  const last = await request<PageResult<CommunitySummary>>({ path: "/communities?page=2&pageSize=4" });
  assert.equal(first.total, 6);
  assert.equal(hasNextPage(first), true);
  assert.equal(hasNextPage(last), false);
  assert.deepEqual(mergePages(first.items, [first.items[3], ...last.items]).map(({ id }) => id), [1, 2, 3, 4, 5, 6]);
  const two = await request<PageResult<Post>>({ path: "/posts?communityId=1&page=2&pageSize=20" });
  const one = await request<PageResult<Post>>({ path: "/posts?communityId=1&page=1&pageSize=20" });
  assert.equal(mergePages(one.items, [one.items[19], ...two.items]).length, 25);
  assert.equal(hasNextPage(two), false);
});

test("membership exit is idempotent and joining approval is independent of posting permission", async () => {
  const mock = client();
  const { request } = mock;
  const member = (id: number) => request<CommunityViewerState>({ path: `/communities/${id}/me`, auth: true });
  const leave = (id: number) => request<CommunityViewerState>({ path: `/communities/${id}/leave`, method: "POST", auth: true });
  const join = (id: number) => request<CommunityViewerState>({ path: `/communities/${id}/join`, method: "POST", auth: true });
  const submit = (communityId: number, sectionId: number) => request<Post>({
    path: "/posts", method: "POST", auth: true, data: { communityId, sectionId, body: "测试正文" },
  });
  await assert.rejects(leave(1), { statusCode: 401 });
  await mock.login("newbie");
  await assert.rejects(leave(1), { statusCode: 409 });
  assert.equal((await join(1)).membership?.status, "APPROVED");
  await submit(1, 1);
  const exited = await leave(1);
  assert.equal(exited.membership?.status, "LEFT");
  assert.equal(exited.membership?.exitReason, "VOLUNTARY");
  assert.deepEqual(await leave(1), exited);
  assert.deepEqual(await member(1), exited);
  await assert.rejects(submit(1, 1), { statusCode: 403 });
  assert.equal((await request<Post>({ path: "/posts/25" })).id, 25);
  assert.equal((await join(3)).joinRequest?.status, "PENDING");
  assert.equal((await submit(3, 13)).community.id, 3);
  assert.equal((await join(2)).joinRequest?.status, "PENDING");
  await assert.rejects(submit(2, 3), { statusCode: 403 });

  await mock.login("removed");
  assert.equal((await member(2)).membership?.exitReason, "REMOVED");
  assert.equal((await join(2)).joinRequest?.status, "PENDING");
  await mock.login("momo");
  assert.equal((await member(1)).leave?.allowed, false);
  await assert.rejects(leave(1), { statusCode: 403 });
  assert.equal((await member(2)).leave?.allowed, true);
});

test("public listing excludes unavailable content while historical archived posts remain readable directly", async () => {
  const { request } = client();
  for (const path of ["/communities/7", "/communities/999", "/posts?communityId=7", "/posts?communityId=1&sectionId=50"]) {
    await assert.rejects(request({ path }), { statusCode: 404 });
  }
  for (const id of [51, 52, 53, 99]) await assert.rejects(request({ path: `/posts/${id}` }), { statusCode: 404 });
  const historical = await request<Post>({ path: "/posts/50" });
  assert.equal(historical.section.status, "ARCHIVED");
  const listing = await request<PageResult<Post>>({ path: "/posts?pageSize=100" });
  assert.equal(listing.total, 26);
  assert.equal(listing.items.some(({ id }) => id >= 50), false);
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

test("profile updates use a field whitelist and password changes revoke every old session", async () => {
  const mock = client();
  const { request } = mock;
  const firstSession = await mock.login("demo");
  const secondSession = await mock.login("demo");
  const profile = { path: "/users/me", method: "PATCH", auth: true } as const;
  const password = { path: "/users/me/password", method: "PATCH", auth: true } as const;
  const update = { displayName: "新的作者名", avatarUrl: "/avatar.png" };
  const newPassword = "new-demo123";
  const me = { path: "/auth/me", auth: true } as const;

  for (const fields of [{ role: "ADMIN" }, { status: "DISABLED" }, { username: "another" }]) {
    await assert.rejects(request({ ...profile, data: { ...update, ...fields } }), { statusCode: 400 });
    assert.deepEqual(await request(me), secondSession.user);
  }
  const updated = await request<User>({ ...profile, data: update });
  assert.deepEqual(await request(me), updated);
  assert.equal((await request<Post>({ path: "/posts/25" })).author.avatarUrl, update.avatarUrl);
  assert.equal((await request<PageResult<Post>>({ path: "/posts" })).items[0].author.displayName, update.displayName);

  await assert.rejects(request({ ...password, data: { oldPassword: "wrong123", newPassword } }), {
    statusCode: 400, message: "原密码不正确",
  });
  await assert.rejects(request({ ...password, data: { oldPassword: "demo12345", newPassword: "lowercase" } }), {
    statusCode: 400,
  });
  const replacement = await request<AuthSession>({
    ...password, data: { oldPassword: "demo12345", newPassword },
  });
  for (const revoked of [firstSession, secondSession]) {
    const response = await mock.send({
      path: me.path, method: "GET", headers: { Authorization: `Bearer ${revoked.token}` },
    });
    assert.equal(response.statusCode, 401);
  }
  assert.equal((await mock.send({
    path: me.path, method: "GET", headers: { Authorization: `Bearer ${replacement.token}` },
  })).statusCode, 200);
  await assert.rejects(mock.login("demo"), { statusCode: 401 });
  assert.deepEqual((await mock.login("demo", newPassword)).user, updated);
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
