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

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  try {
    const directory = await api("/communities");
    const { id } = directory.items.find(({ slug }) => slug === "city-walk");
    const community = await api("/communities/" + id);
    const section = community.sections.find(({ name }) => name === "日常") ?? community.sections[0];
    const owner = await api("/auth/login", { data: { username: "momo", password: "demo12345" } });
    const demo = await api("/auth/login", { data: { username: "demo", password: "demo12345" } });
    const context = await browser.newContext({ permissions: ["microphone"] });
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    await signIn(page, "momo");
    await route(page, `/pages/community-admin/index?communityId=${id}&tab=hooks`);
    const name = "回调验收" + runId;
    const announcement = "自动发布公告 " + runId;
    await page.getByLabel("回调名称", { exact: true }).fill(name);
    await page.locator("textarea").first().fill(JSON.stringify({ when: [], actions: [{ type: "ANNOUNCE", text: announcement }] }));
    await role(page, "试运行").click();
    await page.getByText("试运行匹配，未执行实际动作", { exact: true }).waitFor();
    assert(!(await api(`/communities/${id}/announcements`)).items.some(({ text }) => text === announcement));
    await role(page, "保存回调").click();
    await role(page, "启用回调").click();
    await page.getByText("确认启用", { exact: true }).click();
    await page.getByText("已启用", { exact: true }).waitFor();
    const hook = (await api(`/communities/${id}/hooks`, { token: owner.token })).find((item) => item.name === name);
    assert.equal(hook.enabled, true);
    await api(`/hooks/${hook.id}`, { token: owner.token, method: "PATCH", data: { version: hook.version - 1, enabled: false }, status: 409 });
    await api(`/hooks/${hook.id}/runs`, { token: demo.token, status: 403 });

    await route(page, `/pages/publish/index?communityId=${id}&sectionId=${section.id}`);
    await role(page, "开始录音").click();
    await role(page, "停止并添加").waitFor();
    await page.waitForTimeout(850);
    await role(page, "停止并添加").click();
    await page.getByRole("button", { name: /移除 录音-/ }).waitFor();
    await page.getByRole("button", { name: "涂鸦", exact: true }).click();
    const canvas = page.getByLabel("涂鸦画布");
    await canvas.scrollIntoViewIfNeeded();
    const bounds = await canvas.boundingBox();
    assert(bounds);
    await page.mouse.move(bounds.x + 15, bounds.y + 15); await page.mouse.down();
    await page.mouse.move(bounds.x + 150, bounds.y + 75, { steps: 8 }); await page.mouse.up();
    assert(await canvas.evaluate((canvas) => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data
      .some((v, index) => index % 4 < 3 && v < 250)), "the canvas contains a drawn stroke");
    await page.getByLabel("允许他人复制这幅涂鸦").check();
    await role(page, "预览并保存涂鸦").click();
    await page.getByRole("button", { name: /移除 涂鸦-/ }).waitFor();
    const sending = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/posts" && r.request().method() === "POST");
    await page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
    const { code, data, message } = await (await sending).json();
    assert.equal(code, 0, message);
    const audio = data.attachments.find((item) => item.kind === "AUDIO");
    const doodle = data.attachments.find((item) => item.doodle);
    assert(audio?.duration > 0); assert(doodle?.reusable);
    const savedPost = await api(`/posts/${data.id}`);
    assert.deepEqual(savedPost.attachments.map((item) => item.id), [audio.id, doodle.id]);
    assert.equal((await fetch(new URL(audio.url, base))).headers.get("content-type"), "audio/webm");
    assert.equal((await fetch(new URL(doodle.url, base))).headers.get("content-type"), "image/png");
    await route(page, `/pages/post-detail/index?id=${data.id}`);
    await page.locator("audio[controls]").first().waitFor();
    console.log("PASS native MediaRecorder → FFmpeg audio → post and Canvas → public PNG");

    const second = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const reader = await second.newPage(); reader.setDefaultTimeout(15_000);
      await signIn(reader, "demo");
      await route(reader, `/pages/post-detail/index?id=${data.id}&comments=1`);
      await role(reader, "写评论").click();
      await reader.getByLabel("发表评论", { exact: true }).fill("公开涂鸦复用结果 " + runId);
      await reader.getByText("创建或复用涂鸦", { exact: true }).click();
      await role(reader, "查找可复用涂鸦").click();
      await chooseDropdown(reader.getByRole("combobox", { name: "复制公开作品", exact: true }), doodle.id);
      await reader.waitForFunction(() => {
        const c = document.querySelector('canvas[aria-label="涂鸦画布"]');
        return c && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some((v, index) => index % 4 < 3 && v < 250);
      }, undefined, { timeout: 7000 });
      const upload = reader.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/files" && r.request().method() === "POST");
      await role(reader, "预览并保存涂鸦").click();
      const copied = await (await upload).json();
      assert.equal(copied.code, 0, copied.message);
      assert.equal(copied.data.copiedFromId, doodle.id);
      assert.equal((await fetch(base + `/api/v1/files/${copied.data.id}/content`)).status, 404);
      const commenting = reader.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/posts/${data.id}/comments` && r.request().method() === "POST");
      await reader.getByRole("button", { name: /移除 涂鸦-/ }).waitFor();
      await role(reader, "发布评论").click();
      const reply = await (await commenting).json();
      assert.equal(reply.code, 0, reply.message);
      assert.equal(reply.data.comment.status, "PUBLISHED");
      assert.equal(reply.data.comment.liveAttachments[0].id, copied.data.id);
      await reader.getByText("公开涂鸦复用结果 " + runId, { exact: true }).waitFor();
      assert.equal((await fetch(base + `/api/v1/files/${copied.data.id}/content`)).status, 200);
      await route(reader, `/pages/feed/index?communityId=${id}`);
      await reader.getByRole("region", { name: "社区公告" }).getByText(announcement, { exact: false }).waitFor();
    } finally { await second.close(); }
    await route(page, `/pages/community-admin/index?communityId=${id}&tab=hooks`);
    await chooseDropdown(page.getByRole("combobox", { name: "回调", exact: true }), hook.id);
    await page.getByText(/真实触发 · 成功/).first().waitFor();
    await role(page, "停用回调").click(); await page.getByText("已停用", { exact: true }).waitFor();
    await role(page, "删除回调").click(); await page.getByText("确认删除", { exact: true }).click();
    await page.getByText("已删除，日志仍可查看", { exact: true }).waitFor();
    await page.getByText(/真实触发 · 成功/).first().waitFor();
    console.log("PASS real hook dry-run, enable, event, visible announcement, archived logs and access/version checks; reusable doodle attribution");
    const guestText = `访客查看触发公告 ${runId}`;
    const guestProgram = { when: [
      { field: "actor.signedIn", op: "eq", value: false },
      { field: "post.id", op: "eq", value: data.id },
    ], actions: [{ type: "ANNOUNCE", text: guestText }] };
    const guestHook = await api(`/communities/${id}/hooks`, { token: owner.token, data: {
      name: `访客规则 ${runId}`, event: "AFTER_POST_VIEW", program: guestProgram,
    } });
    {
      const dry = await api(`/hooks/${guestHook.id}/test`, { token: owner.token, data: {
        context: { "post.id": data.id, "actor.signedIn": false },
      } });
      assert.equal(dry.matched, true);
      assert(!(await api(`/communities/${id}/announcements`)).items.some(({ text }) => text === guestText));
      await api(`/hooks/${guestHook.id}/test`, { token: owner.token, data: {
        context: { "post.id": data.id, "actor.signedIn": "false" },
      }, status: 400 });
      const enabled = await api(`/hooks/${guestHook.id}`, { token: owner.token, method: "PATCH", data: { enabled: true, version: guestHook.version } });
      await api(`/posts/${data.id}`, { token: demo.token });
      const signedInRuns = await api(`/hooks/${guestHook.id}/runs`, { token: owner.token });
      assert(signedInRuns.items.every(({ test }) => test));
      const guest = await browser.newPage();
      try {
        await route(guest, `/pages/post-detail/index?id=${data.id}`);
        await guest.locator("audio[controls]").first().waitFor();
        await route(guest, `/pages/feed/index?communityId=${id}`);
        await guest.getByRole("region", { name: "社区公告" }).getByText(guestText, { exact: false }).waitFor();
      } finally { await guest.close(); }
      const stopped = await api(`/hooks/${guestHook.id}`, { token: owner.token, method: "PATCH", data: { enabled: false, version: enabled.version } });
      await api(`/hooks/${guestHook.id}?version=${stopped.version}`, { token: owner.token, method: "DELETE" });
      console.log("PASS guest-only hook from real post view; typed sample and no-write dry run");
    }

  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
