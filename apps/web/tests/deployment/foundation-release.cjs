/* V1.3 foundation checks. Safe only against a disposable loopback DB and a locally built H5. */
const assert = require("node:assert/strict");
const { chromium, webkit, expect } = require("@playwright/test");
const base = process.env.PERFECTLY_LIVE_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1") throw new Error("Use a disposable loopback stack");
const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const username = "rel" + id;
const pass = "testPass@883";
const changedPass = "newPass@778";
const password = "demo12345";
const release = "验收社区 " + id;
const sectionLabel = "分区 " + id;
const guideline = "验收规则：请勿发无关内容";
async function request(path, { token, method, data, status } = {}) {
  const verb = method ?? (data === undefined ? "GET" : "POST");
  const res = await fetch(base + "/api/v1/" + path, {
    method: verb, headers: { ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data === undefined ? {} : { "Content-Type": "application/json" }) },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const body = await res.json();
  if (status) {
    assert.equal(res.status, status, verb + " " + path + ": " + body.message);
    return body;
  }
  assert.equal(body.code, 0, verb + " " + path + ": " + res.status + " " + body.message);
  return body.data;
}
const login = (username, password) => request("auth/login", { data: { username, password } });
const patch = (path, token, data, status) => request(path, { method: "PATCH", token, data, status });
const route = (page, path) => page.goto(base + "/#" + path);
async function signIn(page, user, secret) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(user);
  const input = page.getByLabel("密码", { exact: true });
  await expect(input).toHaveAttribute("type", "password");
  await input.fill(secret);
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/auth/login");
  await page.locator(".auth-submit").click();
  const { code, data, message } = await (await response).json();
  assert.equal(code, 0, message);
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
  return data;
}

(async () => {
  assert.equal((await request("health")).disposableAcceptanceDatabase, true);
  const [{ token: owner, user: ownerInfo }, { token: admin }] = await Promise.all([login("momo", password), login("admin", password)]);
  await request("auth/register", { data: { username, password: "11111111" }, status: 400 });
  const registered = await request("auth/register", { data: { username, password: pass } });
  assert(!JSON.stringify(registered).includes(pass) && !JSON.stringify(registered).includes("passwordHash"));
  await request("auth/register", { data: { username, password: pass }, status: 409 });
  const a = await request("auth/login", { data: { username, password: "badPass@22" }, status: 401 });
  const b = await request("auth/login", { data: { username: username + "z", password: "badPass@22" }, status: 401 });
  assert.equal(a.message, b.message);
  const { token: candidate, user } = await login(username, pass);
  const { token: otherSession } = await login(username, pass);
  await patch("users/me", candidate, { role: "ADMIN" }, 400);
  const named = "测试昵称 " + id;
  assert.equal((await patch("users/me", candidate, { displayName: named })).displayName, named);
  const wrong = await fetch(base + "/api/v1/users/me/password", {
    method: "PATCH", headers: { Authorization: "Bearer " + candidate, "Content-Type": "application/json" },
    body: JSON.stringify({ oldPassword: "wrongPass@3", newPassword: changedPass }),
  });
  assert(!wrong.ok);
  await patch("users/me/password", candidate, { oldPassword: pass, newPassword: changedPass });
  await request("auth/me", { token: candidate, status: 401 });
  await request("auth/me", { token: otherSession, status: 401 });
  const { token: member } = await login(username, changedPass);
  console.log("V1.3 0226–0228 PASS: uniqueness, strong passwords, generic login errors, profile whitelist and session invalidation");

  const communityInput = { name: release, slug: "release-" + id, ownerId: ownerInfo.id, memberPostingOnly: true,
    joinApprovalRequired: false, description: "隔离验收社区" };
  await request("communities", { token: member, data: communityInput, status: 403 });
  const c = await request("communities", { token: admin, data: communityInput });
  const prefix = "communities/" + c.id;
  const publicDirectory = await request("communities?page=1&pageSize=1&keyword=" + encodeURIComponent(release));
  assert(publicDirectory.items.some(({ id }) => id === c.id));
  await request("communities/2147483647", { status: 404 });
  const path = prefix + "/sections";
  const normalRules = { allowedTypes: ["NORMAL"], requiredFields: ["title"], guidelines: [guideline], reviewRequired: true };
  await request(path, { token: member, data: { name: sectionLabel }, status: 403 });
  const section = await request(path, { token: owner, data: { name: sectionLabel, description: "专门验证分区介绍", sortOrder: 7, postingRules: normalRules } });
  const sectionEndpoint = "sections/" + section.id;
  assert.deepEqual((await request(prefix)).sections, []);
  assert.equal((await request(prefix, { token: member })).canReadContent, false);
  const community = () => request(prefix, { token: owner });
  let current = (await community()).sections.find(({ id }) => section.id === id);
  assert.equal(current.description, "专门验证分区介绍");
  assert.deepEqual(current.postingRules.guidelines, [guideline]);
  const post = (data, status) => request("posts", { token: member, data: { communityId: c.id, sectionId: section.id, ...data }, status });
  await post({ title: "未入群成员", body: "权限验收" }, 403);
  await request(prefix + "/join", { token: member, data: {} });
  assert.equal((await request(prefix + "/me", { token: member })).membership.status, "APPROVED");
  await post({ body: "没有标题" }, 400);

  const tagName = "验收标签 " + id;
  await request("admin/tags", { token: member, data: { name: tagName }, status: 403 });
  const tag = await request("admin/tags", { token: admin, data: { name: tagName } });
  const title = "验收关键词 " + id;
  const postInput = { title, body: "普通帖发布和检索", tagIds: [tag.id, tag.id], commentsEnabled: true };
  const queued = await post(postInput);
  assert.equal(queued.status, "PENDING");
  assert.equal(queued.tags.length, 1);
  await request("posts/" + queued.id, { status: 404 });
  assert.equal((await request("posts/mine/" + queued.id, { token: member })).status, "PENDING");
  const review = "moderation/" + queued.id + "/review";
  await request(review, { token: member, data: { targetType: "POST", verdict: "PASS", reason: "无权限" }, status: 403 });
  await request(review, { token: owner, data: { targetType: "POST", verdict: "PASS", reason: "分区发布验收" } });
  await request("posts/" + queued.id, { status: 403 });
  const readQueued = () => request("posts/" + queued.id, { token: member });
  assert.equal((await readQueued()).title, title);
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
  const query = "posts?" + new URLSearchParams({ communityId: c.id, sectionId: section.id, keyword: id, tags: tag.id, from: today, to: today, pageSize: 1 });
  assert.equal((await request(query, { token: member })).items[0].id, queued.id);
  assert.equal((await request(query.replace(encodeURIComponent(id), "no-such-release-filter"), { token: member })).total, 0);
  const outsider = await login("newbie", password);
  await patch("posts/" + queued.id, outsider.token, { title: "他人标题" }, 403);
  await request("posts/" + queued.id, { token: outsider.token, method: "DELETE", status: 403 });
  await patch("admin/tags/" + tag.id, admin, { active: false });
  assert(!(await request("tags?pageSize=100")).items.some(({ id }) => id === tag.id));
  await post({ ...postInput, title: "不能使用停用标签" }, 400);
  assert((await readQueued()).tags.some(({ id }) => id === tag.id));
  console.log("V1.3 0229–0235 PASS: scoped community, real section, gated publishing, tags and combined date/keyword/tag search");

  const publishLater = new Date(Date.now() + 4300).toISOString();
  await patch(sectionEndpoint, owner, { postingRules: { ...normalRules, reviewRequired: false, requiredFields: [], effectiveAt: publishLater } });
  current = (await community()).sections.find(({ id }) => section.id === id);
  assert.deepEqual(current.postingRules.requiredFields, ["title"]);
  await post({ body: "旧规则仍生效" }, 400);
  await new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(publishLater) - Date.now() + 200)));
  current = (await community()).sections.find(({ id }) => section.id === id);
  assert.deepEqual(current.postingRules.requiredFields, ["title"]);
  await post({ body: "新规则仍要求标题" }, 400);
  const changing = await post({ title: "新审核规则", body: "新规则生效后的原文" });
  assert.equal(changing.status, "PUBLISHED");
  const updated = await patch("posts/" + changing.id, member, { body: "编辑后保留的内容 " + id });
  assert.equal((await request("posts/" + changing.id, { token: member })).body, updated.body);
  await request("posts/" + changing.id, { token: member, method: "DELETE" });
  await request("posts/" + changing.id, { status: 404 });
  await patch("posts/" + changing.id, member, { body: "不能复活" }, 404);
  await patch(sectionEndpoint, owner, { status: "DISABLED" });
  assert(!(await community()).sections.some(({ id }) => id === section.id));
  await post({ title: "停用分区", body: "不能新发" }, 400);
  assert.equal((await readQueued()).status, "PUBLISHED");
  await patch(sectionEndpoint, owner, { status: "NORMAL" });

  await request(prefix + "/leave", { token: member, method: "POST" });
  await post({ title: "退出后", body: "不能新发" }, 403);
  await request("posts/" + queued.id, { token: member, status: 403 });
  await request(query, { token: member, status: 403 });
  await patch(prefix, owner, { memberPostingOnly: false });
  await post({ title: "旧配置", body: "非成员仍需先加入社区" }, 403);
  await request(prefix + "/join", { token: member, data: {} });
  assert.equal((await readQueued()).status, "PUBLISHED");
  assert.equal((await post({ title: "再次加入", body: "重新加入后可以发帖" })).status, "PUBLISHED");
  assert((await request( "admin/statistics?communityId=" + c.id + "&from=" + today + "&to=" + today, { token: owner })).totals.posts > 0);
  await request("admin/statistics", { token: member, status: 403 });
  const users = await request("admin/users?" + new URLSearchParams({ username, displayName: named, status: "ACTIVE", from: today, to: today }), { token: admin });
  assert(users.items.some(({ id }) => user.id === id));
  await patch("admin/users/" + user.id + "/status", owner, { status: "DISABLED", reason: "非平台管理员" }, 403);
  const adminMe = await request("auth/me", { token: admin });
  const prevent = await fetch(base + "/api/v1/admin/users/" + adminMe.id + "/status", {
    method: "PATCH", headers: { Authorization: "Bearer " + admin, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "DISABLED", reason: "防止唯一管理员被禁用" }),
  });
  assert(!prevent.ok);
  console.log("V1.3 0266/0268–0271 PASS: timed rule boundary, archive history, member exit, aggregate statistics and authority");

  const engine = process.env.PERFECTLY_BROWSER_ENGINE === "webkit" ? webkit : chromium;
  const browser = await engine.launch({ executablePath: engine === chromium ? process.env.PERFECTLY_E2E_EXECUTABLE : undefined });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    const session = await signIn(page, username, changedPass);
    await route(page, "/pages/profile-edit/index");
    await page.getByLabel("昵称", { exact: true }).fill("浏览器资料 " + id);
    await page.getByRole("button", { name: "保存资料", exact: true }).click();
    await expect.poll(async () => (await request("users/" + user.id + "/profile")).displayName).toBe("浏览器资料 " + id);
    await route(page, `/pages/feed/index?communityId=${c.id}&sectionId=${section.id}`);
    await expect(page.getByRole("heading", { name: release + " / " + sectionLabel, exact: true })).toBeVisible();
    await expect(page.getByText(guideline, { exact: true })).toBeVisible();
    await route(page, `/pages/post-detail/index?id=${queued.id}`);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await route(page, "/pages/search/index");
    await page.getByPlaceholder("搜索标题或正文").fill(title);
    await page.getByRole("button", { name: "搜索", exact: true }).click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await route(page, "/pages/profile/index");
    await page.getByRole("button", { name: "退出登录", exact: true }).click();
    await expect.poll(async () => (await fetch(base + "/api/v1/auth/me", { headers: { Authorization: "Bearer " + session.token } })).status).toBe(401);
    await context.close();
    console.log("V1.3 BROWSER PASS: " + engine.name() + " mobile viewport sign-in, profile write, section guide, detail, search and server logout");
  } finally { await browser.close(); }
  await patch("admin/users/" + user.id + "/status", admin, { status: "DISABLED", reason: "隔离验收禁用" });
  await request("auth/me", { token: member, status: 401 });
  await patch("admin/users/" + user.id + "/status", admin, { status: "ACTIVE", reason: "隔离验收解禁" });
  assert(await login(username, changedPass));
  await patch("admin/users/" + user.id + "/status", admin, { status: "DELETED", reason: "隔离验收逻辑注销" });
  assert.equal((await request("admin/users/" + user.id, { token: admin })).status, "DELETED");
})().catch((error) => { console.error(error); process.exitCode = 1; });
