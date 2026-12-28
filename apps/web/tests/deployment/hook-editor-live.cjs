const { chooseDropdown } = require("../dropdown.cjs");
const assert = require("node:assert/strict");
const { chromium } = require("@playwright/test");

const base = process.env.PERFECTLY_LIVE_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1") throw new Error("Use a disposable local Perfectly instance.");
const runId = Date.now().toString(36);
async function api(path, options = {}) {
  const response = await fetch(base + "/api/v1" + path, {
    method: options.method ?? (options.data ? "POST" : "GET"),
    headers: { ...(options.token ? { Authorization: "Bearer " + options.token } : {}),
      ...(options.data ? { "Content-Type": "application/json" } : {}) },
    body: options.data ? JSON.stringify(options.data) : undefined,
  });
  if (options.status) { assert.equal(response.status, options.status); return; }
  const { code, message, data } = await response.json();
  assert.equal(code, 0, path + ": " + message);
  return data;
}
async function signIn(page, username) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
}
const route = (page, path) => page.goto(base + "/#" + path);
const role = (page, name) => page.getByRole("button", { name, exact: true });

async function main() {
  assert.equal((await api("/health")).disposableAcceptanceDatabase, true);
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  console.log("Chromium", browser.version());
  const { token } = await api("/auth/login", { data: { username: "momo", password: "demo12345" } });
  const demo = await api("/auth/login", { data: { username: "demo", password: "demo12345" } });
  const { id } = (await api("/communities", { token })).items.find(item => item.slug === "city-walk");
  const path = "/communities/" + id;
  const post = (await api("/posts?communityId=" + id, { token })).items[0];
  const management = "/pages/community-admin/index?communityId=" + id + "&tab=hooks";
  const name = "访问控制" + runId;
  try {
    for (const width of [375, 768, 1440]) {
      const page = await browser.newPage({ viewport: { width, height: width === 375 ? 812 : 900 } });
      page.setDefaultTimeout(12000);
      page.on("pageerror", error => console.log(error.message));
      try {
        await signIn(page, "momo");
        await route(page, management);
        await role(page, "新建回调").click();
        await page.getByLabel("回调名称", { exact: true }).fill(name);
        await chooseDropdown(page.getByRole("combobox", { name: "触发事件" }), "BEFORE_POST_VIEW");
        const edit = async text => {
          await page.locator(".cm-content").click();
          await page.keyboard.press("ControlOrMeta+a");
          await page.keyboard.insertText(text);
        };
        await edit('alert("禁止访问");\nif (*)');
        if (process.env.PERFECTLY_HOOK_UNCONFIGURED === "yes") {
          await page.getByText("用AI生成脚本").click();
          await page.getByLabel("描述希望执行的操作").fill("等级不足时拒绝");
          await role(page, "生成候选脚本").click();
          await page.getByRole("alert").filter({ hasText: "未配置模型服务" }).waitFor();
          assert.match(await page.locator(".cm-content").innerText(), /禁止访问/);
          await page.getByText("用AI生成脚本").click();
        }
        await role(page, "保存回调").click();
        await page.getByRole("alert").filter({ hasText: "第2行" }).waitFor();
        await edit('alert("禁止访问");\ncommunity.broadcast("欢迎阅读");\nreturn false;');
        await role(page, "保存回调").click();
        await role(page, "启用回调").click();
        await page.getByText("确定", { exact: true }).click();
        await page.getByText("版本 2 · 已启用").waitFor();
        await api("/posts/" + post.id, { token: demo.token, status: 403 });
        await page.getByText("欢迎阅读", { exact: true }).waitFor();
        await page.getByText("欢迎阅读", { exact: true }).waitFor({ state: "hidden" });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        if (process.env.HOOK_SCREENSHOTS) await page.screenshot({ path: process.env.HOOK_SCREENSHOTS + "/pf-hook-editor-" + width + ".png" });
        await route(page, "/pages/post-detail/index?id=" + post.id);
        await page.getByText("禁止访问", { exact: true }).waitFor();
        await route(page, management); await page.reload();
        await role(page, name).click();
        await page.getByText(/已拦截/).first().waitFor();
        await role(page, "停用回调").click();
        await role(page, "删除回调").click();
        await page.getByText("确定", { exact: true }).click();
        await page.getByText("回调已删除").waitFor();
        console.log("PASS", width, "错误定位、编辑、启用、双账号广播、拦截、日志、删除");
      } catch (error) {
        if (process.env.HOOK_SCREENSHOTS) await page.screenshot({ path: process.env.HOOK_SCREENSHOTS + "/pf-hook-error.png" });
        throw error;
      } finally { await page.close(); }
    }
  } finally {
    await browser.close();
    const remaining = (await api(path + "/hooks", { token })).filter(item => item.name === name);
    for (const item of remaining) {
      const stopped = item.enabled ? await api("/hooks/" + item.id, { token, method: "PATCH", data: { enabled: false, version: item.version } }) : item;
      await api("/hooks/" + item.id + "?version=" + stopped.version, { token, method: "DELETE" });
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
