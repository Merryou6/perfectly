const { chooseDropdown } = require("../dropdown.cjs");
/* Safe only on a disposable local stack: publishes a card on a seeded demo community. */
const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");
const base = process.env.PERFECTLY_LIVE_BASE || process.env.PERFECTLY_LIVE_URL;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || !["127.0.0.1", "localhost"].includes(new URL(base).hostname)) throw new Error("Disposable loopback test only");
async function request(path, { token, data, code = 0, method = "GET" } = {}) {
  const res = await fetch(base + "/api/v1" + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: data === undefined ? undefined : JSON.stringify(data) });
  const body = await res.json();
  assert.equal(body.code, code, `${method} ${path}: ${res.status} ${body.message}`);
  return body.data;
}
async function run() {
  const password = "demo12345";
  const { token } = await request("/auth/login", { method: "POST", data: { username: "demo", password } });
  const { token: outsider } = await request("/auth/login", { method: "POST", data: { username: "momo", password } });
  const { items } = await request("/management/communities", { token });
  const community = items.find(({ slug }) => slug === "film-and-light");
  assert(community);
  const route = "/communities/" + community.id + "/pages/home";
  await request(route + "/resources", { token: outsider, code: 403 });
  await request(route + "/preview-data", { method: "POST", token: outsider, data: { schema: {} }, code: 403 });
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE || process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
  try {
    const page = await browser.newPage();
    await page.goto(base);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill("demo");
    await page.getByLabel("密码", { exact: true }).fill(password);
    await page.locator(".auth-submit").click();
    await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
    await page.goto(base + "/#/pages/community-admin/index?communityId=" + community.id);
    await page.getByRole("button", { name: "管理卡片", exact: true }).click();
    const binding = page.getByRole("group", { name: "真实数据绑定", exact: true }).first();
    await chooseDropdown(binding.getByRole("combobox", { name: "访问范围", exact: true }), "members");
    await chooseDropdown(binding.getByRole("combobox", { name: "实时数据源", exact: true }), "community");
    const field = binding.getByRole("checkbox", { name: "成员数", exact: true });
    if (!(await field.isChecked())) await field.check();
    await binding.getByRole("button", { name: "预览真实数据" }).click();
    await expect(binding.getByLabel("实时数据预览").getByText(/^成员：/)).toBeVisible();
    await page.getByRole("button", { name: "保存草稿", exact: true }).click();
    await expect.poll(async () => (await request(route + "/draft", { token })).draftSchema.cards[0].binding?.source).toBe("community");
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByText("确认发布", { exact: true }).click();
    const firstCard = (await request(route + "/draft", { token })).draftSchema.cards[0].id;
    await expect.poll(async () => (await request(route, { token }))?.schema.cards.find(({ id }) => id === firstCard)?.access).toBe("members");
    await request(route + "/cards/" + firstCard + "/data", { code: 404 });
    const data = await request(route + "/cards/" + firstCard + "/data", { token });
    assert(data.items[0].memberCount >= 1);
    const before = await request(route + "/draft", { token });
    const previous = before.versions.find((version) => version.versionNo === before.published.versionNo);
    assert(previous);
    const interim = structuredClone(before.published.schema);
    interim.cards[0].title = "临时验证版本 " + Date.now();
    const published = await request(route + "/publish", { token, method: "POST", data: { schema: interim, changeSummary: "隔离验收版本" } });
    await request(route + "/rollback", { token: outsider, method: "POST", data: { versionId: previous.id }, code: 403 });
    const restored = await request(route + "/rollback", { token, method: "POST", data: { versionId: previous.id } });
    assert(restored.published.versionNo > published.published.versionNo);
    assert.deepEqual(restored.published.schema, before.published.schema);
    const historical = await request(`/community-pages/${before.pageId}/versions/${previous.id}`, { token });
    assert.deepEqual(historical.schema, before.published.schema);
    const restoredVersion = restored.versions.find((version) => version.versionNo === restored.published.versionNo);
    const historyAfterRollback = await request(`/community-pages/${before.pageId}/versions/${restoredVersion.id}`, { token });
    assert.equal(historyAfterRollback.previous?.versionNo, published.published.versionNo);
    assert.deepEqual(historyAfterRollback.previous.schema, published.published.schema);

    const announcementsPath = "/communities/" + community.id + "/pages/announcements";
    const marker = "qa" + Date.now().toString(36);
    const details = await request("/management/communities/" + community.id, { token });
    const sectionId = details.sections.find(({ active }) => active !== false).id;
    const fixture = await request("/posts", { token, method: "POST", data: {
      communityId: community.id, sectionId, title: "本地卡片筛选 " + marker, body: "Disposable browser fixture",
    } });
    assert.equal(fixture.status, "PUBLISHED");
    const announcements = {
      version: 1, theme: { accent: "ocean" }, layout: { type: "grid", columns: 3 },
      cards: [
        { id: "search", type: "action", title: "筛选公告 " + marker, body: "", action: "refresh",
          binding: { source: "posts", sectionId, query: marker, fields: ["title"], limit: 2 } },
        { id: "disabled", type: "action", title: "停用公告 " + marker, body: "", enabled: false, action: "browse-posts" },
      ],
    };
    await request(announcementsPath + "/draft", { token, method: "PUT", data: { schema: announcements } });
    const originalPublicAnnouncements = await request(announcementsPath);
    assert(!originalPublicAnnouncements?.schema.cards.some(({ title }) => title.includes(marker)), "draft leaked");
    await chooseDropdown(page.getByRole("combobox", { name: "目标页面", exact: true }), "announcements");
    await expect(page.getByLabel("只读卡片预览").getByRole("heading", { name: announcements.cards[0].title })).toBeVisible();
    await page.getByRole("button", { name: "读取预览数据", exact: true }).click();
    const editorPreview = page.getByLabel("只读卡片预览");
    await expect(editorPreview.getByText("标题：" + fixture.title, { exact: true })).toBeVisible();
    await expect(editorPreview.getByRole("button", { name: "刷新数据" })).toBeDisabled();
    await expect(editorPreview.getByRole("heading", { name: announcements.cards[1].title })).toHaveCount(0);
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByText("确认发布", { exact: true }).click();
    await expect.poll(async () => (await request(announcementsPath))?.schema.cards[0].title).toBe(announcements.cards[0].title);
    const filtered = await request(announcementsPath + "/cards/search/data");
    assert.deepEqual(filtered.items, [{ title: fixture.title }]);
    await request(announcementsPath + "/cards/disabled/action", { method: "POST", code: 404 });
    const visitorPage = await browser.newPage();
    await visitorPage.goto(base + "/#/pages/feed/index?communityId=" + community.id + "&pageKey=announcements");
    await expect(visitorPage.getByRole("heading", { name: announcements.cards[0].title })).toBeVisible();
    await expect(visitorPage.getByRole("button", { name: "社区首页", exact: true })).toBeVisible();
    await expect(visitorPage.getByRole("heading", { name: announcements.cards[1].title })).toHaveCount(0);
    if (process.env.PERFECTLY_MODEL_FIXTURE === "1") {
      const ai = page.getByRole("region", { name: "自然语言生成卡片" });
      await ai.getByLabel("页面需求").fill("新增测试欢迎卡");
      await ai.getByRole("button", { name: "生成草稿", exact: true }).click();
      const generated = ai.getByRole("region", { name: "生成草稿预览" });
      await expect(generated.getByRole("heading", { name: "联调生成卡片", exact: true })).toBeVisible();
      const generation1 = await request(announcementsPath + "/draft", { token });
      const draft1 = generation1.versions.find(({ status }) => status === "DRAFT");
      assert(draft1);
      await generated.getByRole("button", { name: "手机预览", exact: true }).click();
      await expect(generated.locator(".card-preview-frame")).toHaveCSS("width", "360px");
      await ai.getByLabel("页面需求").fill("继续修改测试欢迎卡");
      await ai.getByRole("button", { name: "继续修改草稿", exact: true }).click();
      await expect.poll(async () => (await request(announcementsPath + "/draft", { token })).versions.find(({ status }) => status === "DRAFT")?.id).not.toBe(draft1.id);
      const delta = generated.getByLabel("生成变更详情");
      await expect(delta.getByText("无", { exact: true })).toHaveCount(4);
      assert.equal((await request(announcementsPath)).schema.cards[0].title, announcements.cards[0].title);
      await generated.getByRole("button", { name: "放弃草稿", exact: true }).click();
      await expect(generated).toHaveCount(0);
      console.log("LIVE CARD AI FIXTURE PASS: generate, visual phone preview, iterate relative to previous draft, discard without publishing");
      const actionSelector = page.getByRole("combobox", { name: "点击动作", exact: true }).first();
      await chooseDropdown(actionSelector, "browse-posts");
      await page.getByRole("button", { name: "保存草稿", exact: true }).click();
      await expect.poll(async () => (await request(announcementsPath + "/draft", { token })).draftSchema.cards[0].action).toBe("browse-posts");
      await request(announcementsPath + "/action-suggestion", { token: outsider, method: "POST", code: 403,
        data: { card: announcements.cards[0], prompt: "只刷新当前卡片" } });
      const actionBox = page.locator("details").filter({ hasText: "用自然语言生成此卡片动作" }).first();
      await actionBox.locator("summary").click();
      await actionBox.getByLabel("动作需求", { exact: true }).fill("只刷新当前卡片");
      await actionBox.getByRole("button", { name: "生成动作建议", exact: true }).click();
      const actionPreview = actionBox.getByRole("region", { name: "动作建议预览" });
      await expect(actionPreview.getByText("刷新数据", { exact: true })).toBeVisible();
      assert.equal((await request(announcementsPath + "/draft", { token })).draftSchema.cards[0].action, "browse-posts");
      await actionPreview.getByRole("button", { name: "应用到当前草稿", exact: true }).click();
      await expect(actionSelector).toHaveText("刷新数据");
      assert.equal((await request(announcementsPath + "/draft", { token })).draftSchema.cards[0].action, "browse-posts");
      const target = page.getByLabel("目标页面");
      await chooseDropdown(target, "home");
      await expect(page.getByText("放弃未保存的改动？", { exact: true })).toBeVisible();
      await page.locator(".taro-model__cancel").click();
      await expect(target).toHaveText("社区公告页");
      await expect(actionSelector).toHaveText("刷新数据");
      await chooseDropdown(target, "home");
      await page.getByText("确认切换", { exact: true }).click();
      await expect(target).toHaveText("社区首页");
      assert.equal((await request(announcementsPath + "/draft", { token })).draftSchema.cards[0].action, "browse-posts");
      console.log("LIVE CARD ACTION AI FIXTURE PASS: validated suggestion, local-only apply; cancel preserves unsaved changes, confirmed switch discards");
    }
    console.log("LIVE CARD STORY PASS: real page selector, read-only layout and scoped filter preview, announcements publish, disabled action 404, public renderer");
    console.log("LIVE CARD BINDING PASS: editor preview, save, publish, member rows and anonymous exclusion, rollback as a new version");
  } finally { await browser.close(); }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
