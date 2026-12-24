const { chooseDropdown } = require("../dropdown.cjs");
/* Browser + real API smoke. Use a disposable, seeded stack: the test creates custom fields and a board. */
const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");

const base = process.env.PERFECTLY_LIVE_BASE || process.env.PERFECTLY_LIVE_URL;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || !["127.0.0.1", "localhost"].includes(new URL(base).hostname)) {
  throw new Error("Set PERFECTLY_LIVE_DISPOSABLE=yes and supply a loopback PERFECTLY_LIVE_BASE or PERFECTLY_LIVE_URL");
}
const password = "demo12345";
const label = Date.now().toString(36);
const fieldName = "积分 " + label;
const boardName = "排行 " + label;
async function request(path, { method = "GET", token, data, code = 0 } = {}) {
  const headers = { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) };
  const res = await fetch(base + "/api/v1" + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
  const body = await res.json();
  assert.equal(body.code, code, `${method} ${path}: ${res.status} ${body.message}`);
  return body.data;
}
async function login(name) {
  return request("/auth/login", { method: "POST", data: { username: name, password } });
}

async function run() {
  const { user, token } = await login("demo");
  const { token: outsider } = await login("momo");
  const { items } = await request("/management/communities", { token });
  const community = items.find(({ slug }) => slug === "film-and-light");
  assert(community);
  const endpoint = "/communities/" + community.id;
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
    await page.getByRole("button", { name: "成员资料卡" }).click();

    await page.getByRole("button", { name: "新增自定义字段" }).click();
    await page.getByLabel("字段名称").fill(fieldName);
    await page.getByLabel("字段标识").fill("qa_" + label);
    await chooseDropdown(page.getByRole("combobox", { name: "字段类型", exact: true }), "NUMBER");
    await page.getByRole("button", { name: "创建字段" }).click();
    await expect(page.getByRole("button", { name: "编辑 " + fieldName })).toBeVisible();
    const fields = await request(endpoint + "/custom-fields", { token });
    const field = fields.find(({ name }) => name === fieldName);
    assert(field && field.memberEditable && field.public);
    await request(endpoint + "/profiles/" + user.id + "/fields", { token: outsider, code: 403 });
    await request(endpoint + "/profiles/" + user.id + "/fields", { token, method: "PUT", data: { values: [
      { fieldId: field.id, value: 88 }, { fieldId: 2_000_000_000, value: 1 },
    ] }, code: 404 });
    const profile = await request(endpoint + "/profiles/" + user.id + "/fields", { token });
    assert.equal(profile.fields.find(({ id }) => id === field.id).value, null, "failed batch was rolled back");

    await expect(page.getByRole("button", { name: "资料卡片设置", exact: true })).toHaveCount(0);
    const publicProfile = await request(endpoint + "/profiles/" + user.id);
    assert.equal(publicProfile.fields.find(({ id }) => id === field.id)?.value, null);
    await page.goto(base + "/#/pages/customization/index?communityId=" + community.id + "&userId=" + user.id);
    await expect(page.locator(".profile-field-list div").filter({ hasText: fieldName }).locator("dd")).toHaveText("暂无");
    await page.goto(base + "/#/pages/community-admin/index?communityId=" + community.id);

    await page.getByRole("button", { name: "排行榜", exact: true }).click();
    await page.getByRole("button", { name: "新增排行榜" }).click();
    await page.getByLabel("榜单名称").fill(boardName);
    await chooseDropdown(page.getByRole("combobox", { name: "排名字段", exact: true }), String(field.id));
    await page.getByRole("button", { name: "创建排行榜" }).click();
    await expect(page.getByRole("button", { name: "编辑 " + boardName })).toBeVisible();
    console.log("LIVE CUSTOMIZATION PASS: scoped field permissions, atomic writes, automatic public fields and ranking management");

    await page.goto(base + "/#/pages/customization/index?communityId=" + community.id);
    await page.getByLabel(fieldName, { exact: true }).fill("73.5");
    await page.getByRole("button", { name: "保存字段值" }).click();
    const board = page.locator("section.management-panel").filter({ has: page.getByRole("heading", { name: boardName, exact: true }) });
    await expect(board.getByRole("cell", { name: "73.5", exact: true })).toBeVisible();
    await board.getByRole("row", { name: /73\.5/ }).getByRole("button").click();
    await expect(page.locator(".profile-field-list div").filter({ hasText: fieldName }).getByText("73.5", { exact: true })).toBeVisible();
    console.log("LIVE CUSTOMIZATION PASS: end-user field save, ranking refresh and author profile card");

    await page.goto(base + "/#/pages/community-admin/index?communityId=" + community.id);
    await page.getByRole("button", { name: "社区主题", exact: true }).click();
    const reset = page.waitForResponse((res) => new URL(res.url()).pathname.endsWith(endpoint + "/theme") && res.request().method() === "DELETE");
    await page.getByRole("button", { name: "恢复默认主题" }).click();
    await page.getByText("确认恢复", { exact: true }).click();
    assert.equal((await (await reset).json()).code, 0);
    await expect.poll(async () => (await request(endpoint + "/theme")).accentColor).toBe("#31704A");
    await page.getByLabel("主题颜色").fill("#91444a");
    await chooseDropdown(page.getByRole("combobox", { name: "显示模式", exact: true }), "DARK");
    await expect(page.getByText("预览中，尚未保存。")).toBeVisible();
    await expect(page.locator(".community-theme")).toHaveAttribute("data-theme-mode", "dark");
    assert.equal((await request(endpoint + "/theme")).accentColor, "#31704A");

    const saveTheme = page.waitForResponse((res) => new URL(res.url()).pathname.endsWith(endpoint + "/theme") && res.request().method() === "PUT");
    await page.getByRole("button", { name: "保存社区主题" }).click();
    const persisted = await (await saveTheme).json();
    assert.equal(persisted.code, 0, persisted.message);
    await expect.poll(async () => (await request(endpoint + "/theme")).accentColor).toBe("#91444a");
    await page.goto(base + "/#/pages/feed/index?communityId=" + community.id);
    await expect(page.locator(".community-hero")).toHaveAttribute("data-theme-mode", "dark");
    await expect(page.locator(".community-hero")).toHaveCSS("border-top-color", "rgb(145, 68, 74)");
    console.log("LIVE CUSTOMIZATION PASS: theme preview does not save, persisted dark theme applied on real feed");
  } finally {
    await browser.close();
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
