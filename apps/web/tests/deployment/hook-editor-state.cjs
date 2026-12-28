const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");
const { chooseDropdown } = require("../dropdown.cjs");
const { catalog } = require("@perfectly/contracts/hook-catalog");

const mode = process.argv[2];
assert(["mock", "live"].includes(mode));
const live = mode === "live";
const base = new URL(live ? process.env.PERFECTLY_LIVE_BASE : process.env.PERFECTLY_E2E_URL);
assert.equal(base.hostname, "127.0.0.1");
assert.equal(base.protocol, "http:");
const prefix = "补全验收" + Date.now();

async function checkEntrances(page, api, action) {
  const signIn = username => api("auth/login", { method: "POST", data: { username, password: "demo12345" } });
  const [admin, commenter, owner] = await Promise.all([signIn("admin"), signIn("demo"), signIn("momo")]);
  const tag = Date.now().toString(36);
  const postAs = (session, path, data) => api(path, { method: "POST", data }, session.token);
  for (const mode of ["search", "notification"]) {
    const title = mode + tag;
    const community = await postAs(admin, "communities", { slug: "entrance-" + title, name: title,
      ownerId: owner.user.id, joinApprovalRequired: false });
    const root = "communities/" + community.id;
    const post = await postAs(owner, "posts", { communityId: community.id, sectionId: community.sections[0].id, title, body: "正文" });
    if (mode === "notification") {
      await postAs(commenter, root + "/join", {});
      await postAs(commenter, "posts/" + post.id + "/comments", { body: "入口验收" });
    }
    const welcome = "<b>欢迎</b>" + title;
    const rule = await postAs(owner, root + "/hooks", { name: title, event: "USER_ONLINE", script: 'community.broadcast("' + welcome + '")' });
    const path = "hooks/" + rule.id;
    const active = await api(path, { method: "PATCH", data: { enabled: true, version: rule.version } });
    try {
      const runs = () => api(path + "/runs");
      if (mode === "notification") {
        await page.goto(base.origin + "/#/pages/social/index?tab=notifications");
        const item = page.getByRole("article").filter({ hasText: "你的帖子有新评论" }).first();
        await item.waitFor();
        assert.equal((await runs()).total, 0);
        await item.getByRole("button", { name: "打开关联对象" }).click();
      } else {
        await page.goto(base.origin + "/#/pages/search/index");
        await page.getByPlaceholder("搜索标题或正文").fill(title);
        await action("搜索").click();
        const result = page.getByText(title, { exact: true }).first();
        await result.waitFor();
        assert.equal((await runs()).total, 0);
        await result.click();
      }
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      await page.getByText(welcome, { exact: true }).waitFor();
      await page.reload();
      await page.getByRole("heading", { name: title, exact: true }).waitFor();
      await expect.poll(async () => (await runs()).total).toBe(1);
      assert.equal((await runs()).items[0].info.userId, owner.user.id);
      console.log("PASS A08/A10", mode, title, "post", post.id, "one welcome on detail, literal text");
    } finally {
      const disabled = await api(path, { method: "PATCH", data: { enabled: false, version: active.version } });
      await api(path + "?version=" + disabled.version, { method: "DELETE" });
    }
  }
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.setDefaultTimeout(12000);
  page.on("pageerror", err => errors.push(err.message));
  page.on("request", req => { if (!live && /^\/(api|communities|hooks)\//.test(new URL(req.url()).pathname)) errors.push(req.url()); });
  const action = name => page.getByRole("button", { name, exact: true });
  const editor = page.getByRole("region", { name: "回调编辑器" });
  const code = editor.locator(".cm-content");
  const edit = async value => {
    await code.click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText(value);
  };
  const select = event => chooseDropdown(editor.getByRole("combobox", { name: "触发事件" }), event);
  let token;
  let community = 1;
  const api = async (path, options = {}, auth = token) => {
    const result = await page.request.fetch(base.origin + "/api/v1/" + path, {
      ...options, headers: auth ? { Authorization: "Bearer " + auth } : {}, maxRedirects: 0,
    });
    const body = await result.json();
    assert.equal(body.code, 0, body.message);
    return body.data;
  };
  try {
    if (live) {
      assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, "yes");
      assert.equal((await api("health")).disposableAcceptanceDatabase, true);
      token = (await api("auth/login", { method: "POST", data: { username: "momo", password: "demo12345" } })).token;
      community = (await api("communities")).items.find(row => row.slug === "city-walk").id;
      assert.deepEqual(await api("hooks/events"), catalog);
    }
    await page.goto(base.origin);
    await action("登录").click();
    await page.getByLabel("用户名", { exact: true }).fill("momo");
    await page.getByLabel("密码", { exact: true }).fill("demo12345");
    await page.locator(".auth-submit").click();
    await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
    await page.goto(base.origin + "/#/pages/community-admin/index?communityId=" + community + "&tab=hooks");
    await action("新建回调").click();
    for (const { event, parameters, methods } of catalog) {
      await select(event);
      await code.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Control+Space");
      const options = page.locator(".cm-tooltip-autocomplete .cm-completionLabel");
      await options.first().waitFor();
      const labels = Object.entries(parameters).flatMap(([key, names]) => [key, ...names.split(", ").map(name => key + "." + name)]);
      assert.deepEqual((await options.allTextContents()).sort(), [...labels, ...methods.map(item => item.split("(")[0])].sort(), event);
      await page.keyboard.press("Escape");
    }
    console.log("PASS A11/A18", browser.version(), mode, catalog.length, "event-specific completion lists");
    await select("AFTER_POST_VIEW");
    for (const name of ["甲", "乙"]) {
      if (name === "乙") { await action("新建回调").click(); await select("AFTER_POST_VIEW"); }
      await editor.getByLabel("回调名称").fill(prefix + name);
      const script = 'console.log("' + name + '")';
      await edit(script);
      if (live && name === "甲") {
        await editor.getByText("用AI生成脚本").click();
        for (const prompt of ["fixture-invalid", "fixture-unavailable"]) {
          await editor.getByLabel("描述希望执行的操作").fill(prompt);
          const response = page.waitForResponse(r => r.url().endsWith("/hooks/generate"));
          await action("生成候选脚本").click();
          assert.equal((await response).status(), 503);
          await editor.getByRole("alert").waitFor();
          await expect(code).toHaveText(script);
        }
        await editor.getByText("用AI生成脚本").click();
        console.log("PASS A12 invalid output and unavailable fixture preserve handwritten code");
      }
      await action("保存回调").click();
      await editor.getByText("版本 1 · 已停用").waitFor();
    }
    for (const name of ["甲", "乙", "甲", "乙"]) {
      await action(prefix + name).click();
      await expect(code).toHaveText('console.log("' + name + '")');
      await code.click();
      await page.keyboard.press("Control+z");
      await expect(code).toHaveText('console.log("' + name + '")');
      await expect(action("保存回调")).toBeDisabled();
    }
    if (live) await checkEntrances(page, api, action);
    assert.deepEqual(errors, []);
    console.log("PASS A11", mode, "switching scripts four times keeps separate undo history, both disabled");
  } finally {
    try {
      if (token) {
        const rows = await api("communities/" + community + "/hooks");
        for (const item of rows.filter(item => item.name.startsWith(prefix))) {
          assert.equal(item.enabled, false);
          await api("hooks/" + item.id + "?version=" + item.version, { method: "DELETE" });
        }
      }
    } finally { await browser.close(); }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
