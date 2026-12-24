const { chooseDropdown } = require("../dropdown.cjs");
/* Run only against a disposable, seeded real database. Creates a unique QA account,
   rules, moderation records and a post; it does not run against production. */
const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");

const base = process.env.PERFECTLY_LIVE_ADMIN_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || !["127.0.0.1", "localhost"].includes(new URL(base).hostname)) {
  throw new Error("PERFECTLY_LIVE_ADMIN_BASE must be a loopback URL for a disposable stack");
}
const password = "demo12345";
const tag = Date.now().toString(36);
const username = "admqa" + tag;
const title = "待审核集成用例 " + tag;
const headers = (token) => ({ "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) });

async function request(path, { token, method = "GET", data, code = 0 } = {}) {
  const res = await fetch(base + "/api/v1" + path, { method, headers: headers(token), body: data === undefined ? undefined : JSON.stringify(data) });
  const body = await res.json();
  assert.equal(body.code, code, `${method} ${path}: ${res.status} ${body.message}`);
  return body.data;
}

async function login(username) {
  return request("/auth/login", { method: "POST", data: { username, password } });
}
async function loginInBrowser(page, name) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(name);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}
async function run() {
  assert.equal((await request("/health")).disposableAcceptanceDatabase, true);
  const { token: owner } = await login("demo");
  const { token: admin } = await login("admin");
  const { token: foreignOwner } = await login("momo");
  await request("/auth/register", { method: "POST", data: { username, password, displayName: "验收账号 " + tag } });
  const { token: applicant, user } = await login(username);
  const communities = await request("/management/communities?pageSize=100", { token: owner });
  const community = communities.items.find((row) => row.slug === "film-and-light");
  assert(community);
  const id = community.id;
  const details = await request("/management/communities/" + id, { token: owner });
  await request("/management/communities/" + id, { token: foreignOwner, code: 403 });
  await request("/communities/" + id + "/join", { method: "POST", token: applicant, data: { reason: "联调审批" } });
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE || undefined });
  try {
    const ownerPage = await browser.newPage();
    await loginInBrowser(ownerPage, "demo");
    await ownerPage.goto(base + "/#/pages/community-admin/index?communityId=" + id);
    await ownerPage.getByRole("button", { name: "加入申请", exact: true }).click();
    await ownerPage.getByRole("listitem").filter({ hasText: "@" + username }).getByRole("button", { name: "批准", exact: true }).click();
    await ownerPage.getByLabel("审批说明 " + username).fill("集成审批通过");
    await ownerPage.getByRole("button", { name: "确认批准", exact: true }).click();
    await expect.poll(async () => (await request("/communities/" + id + "/me", { token: applicant })).membership?.status).toBe("APPROVED");
    await ownerPage.getByRole("button", { name: "成员管理", exact: true }).click();
    await ownerPage.getByLabel("用户名或昵称").fill(username);
    await Promise.all([
      ownerPage.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/v1/communities/" + id + "/manage/members" && url.searchParams.get("keyword") === username;
      }),
      ownerPage.getByRole("button", { name: "搜索成员" }).click(),
    ]);
    await expect(ownerPage.locator(".management-list > li")).toHaveCount(1);
    const memberRow = ownerPage.getByRole("listitem").filter({
      has: ownerPage.getByText("验收账号 " + tag + " · @" + username, { exact: true }),
    });
    await memberRow.getByRole("button", { name: "限制发帖" }).click();
    await memberRow.getByLabel("处理原因 " + username).fill("集成限制发帖");
    const [memberUpdate] = await Promise.all([
      ownerPage.waitForResponse((response) => response.request().method() === "PATCH" &&
        new URL(response.url()).pathname === "/api/v1/communities/" + id + "/members/" + user.id),
      memberRow.getByRole("button", { name: "确认限制发帖", exact: true }).click(),
    ]);
    const update = await memberUpdate.json();
    assert.equal(update.code, 0, "Browser member update: " + update.message);
    await expect.poll(async () => (await request("/communities/" + id + "/manage/members?keyword=" + username, { token: owner })).items.find((member) => member.user.id === user.id)?.postingRestricted).toBe(true);
    await request("/posts", { method: "POST", token: applicant, data: {
      communityId: id, sectionId: details.sections[0].id, title: "应受限", body: "不应能发布",
    }, code: 403 });
    console.log("LIVE ADMIN PASS: join review, member search, restriction persisted and enforced, cross-community 403");

    const uniqueWord = "perfqa" + tag;
    const word = await request("/sensitive-words?communityId=" + id, { method: "POST", token: owner,
      data: { word: uniqueWord, active: true, action: "PENDING" } });
    const post = await request("/posts", { method: "POST", token: owner, data: {
      communityId: id, sectionId: details.sections[0].id, title, body: "Moderation integration fixture " + uniqueWord,
    } });
    assert.equal(post.status, "PENDING");
    await request("/posts/" + post.id, { code: 404 });
    const queue = "/moderation?communityId=" + id + "&targetType=POST&status=PENDING";
    const matched = await request(queue + "&targetId=" + post.id + "&keyword=" + encodeURIComponent(title), { token: owner });
    assert.equal(matched.total, 1);
    assert.equal(matched.items[0].targetId, post.id);
    assert.equal((await request(queue + "&targetId=" + (post.id + 1) + "&keyword=" + encodeURIComponent(title), { token: owner })).total, 0);
    await request(queue + "&targetId=0", { token: owner, code: 400 });
    const stale = await request("/moderation/" + post.id + "?targetType=POST", { token: owner });
    await ownerPage.getByRole("button", { name: "内容审核", exact: true }).click();
    await ownerPage.getByRole("button", { name: "查看帖子 " + post.id, exact: true }).click();
    await ownerPage.getByLabel("处置原因").fill("验收放行");
    await ownerPage.getByRole("button", { name: "通过", exact: true }).click();
    await expect.poll(async () => (await request("/moderation/" + post.id + "?targetType=POST", { token: owner })).item.status).toBe("PASS");
    await expect(ownerPage.getByRole("button", { name: "查看帖子 " + post.id, exact: true })).toHaveCount(0);
    await chooseDropdown(ownerPage.getByRole("combobox", { name: "内容状态" }), "PUBLISHED");
    await ownerPage.getByRole("button", { name: "查看帖子 " + post.id, exact: true }).click();
    await ownerPage.locator("summary").filter({ hasText: "处置记录" }).click();
    await expect(ownerPage.getByText("验收放行", { exact: true })).toBeVisible();
    await request("/posts/" + post.id, { code: 403 });
    const publicPost = await request("/posts/" + post.id, { token: applicant });
    assert.equal(publicPost.title, title);
    await request("/moderation/" + post.id + "/review", { method: "POST", token: owner, code: 409,
      data: { targetType: "POST", verdict: "HIDE", revision: stale.item.revision, reason: "不接受过期资料" } });
    await request("/sensitive-words/" + word.id + "?communityId=" + id, { method: "DELETE", token: owner });
    console.log("LIVE ADMIN PASS: moderation queue, approval, visible post, audit readback, stale revision 409");

    await ownerPage.getByRole("button", { name: "社区统计", exact: true }).click();
    await expect(ownerPage.getByRole("heading", { name: "胶片与光使用统计" })).toBeVisible();
    await expect(ownerPage.getByText("当前获准成员", { exact: true })).toBeVisible();
    const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
    const statistics = await request(`/admin/statistics?communityId=${id}&from=${today}&to=${today}`, { token: owner });
    assert(statistics.totals.posts >= 1);
    assert(statistics.totals.users >= 1);

    const platformPage = await browser.newPage();
    await loginInBrowser(platformPage, "admin");
    await platformPage.getByRole("button", { name: "平台管理", exact: true }).click();
    await platformPage.getByLabel("用户名", { exact: true }).fill(username);
    await platformPage.getByRole("button", { name: "查询用户" }).click();
    await platformPage.getByRole("button", { name: "查看用户 " + username }).click();
    await expect(platformPage.getByRole("heading", { name: "验收账号 " + tag + " · @" + username })).toBeVisible();
    await platformPage.getByRole("button", { name: "平台社区", exact: true }).click();
    await expect(platformPage.getByRole("button", { name: "查看社区 胶片与光" })).toBeVisible();
    await platformPage.getByRole("button", { name: "使用统计", exact: true }).click();
    await expect(platformPage.getByRole("heading", { name: "全平台使用统计" })).toBeVisible();
    await request("/admin/users/" + user.id, { token: admin });
    console.log("LIVE ADMIN PASS: community statistics and platform users, communities and statistics");
  } finally {
    await browser.close();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
