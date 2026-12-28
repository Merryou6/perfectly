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
  assert.equal((await api("/health")).disposableAcceptanceDatabase, true);
  const owner = await api("/auth/login", { data: { username: "momo", password: "demo12345" } });
  const demo = await api("/auth/login", { data: { username: "demo", password: "demo12345" } });
  const { id } = (await api("/communities")).items.find(({ slug }) => slug === "city-walk");
  const name = "回调验收" + runId;
  const decoration = '/communities/' + id + '/decoration';
  const token = owner.token;
  const initial = await api(decoration+'/draft',{token});
  const home = (await api(decoration,{token})).page;
  let temporary;
  const revision = state=>({expectedRevision:state.revision,baseVersionId:state.currentVersionId});
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  try {
    // A published gallery or reading template may intentionally omit announcements.
    if (!Object.values(home.blocks).some(b=>b.type==='announcements' && b.access!=='admins' && !home.mobile?.overrides?.[b.id]?.hidden)) {
      assert.equal(initial.draft,null);
      assert.ok(initial.currentVersionId);
      const document = require('@perfectly/contracts/decoration-policy').classicDecoration();
      const saved = await api(decoration+'/draft',{token,method:'PUT',data:{...revision(initial),document}});
      temporary = await api(decoration+'/publish',{token,data:{...revision(saved),operationId:'news-'+runId,changeSummary:'验证回调公告展示'}});
    }
    const community = await api("/communities/" + id, { token: owner.token });
    const section = community.sections.find(({ name }) => name === "日常") ?? community.sections[0];
    const context = await browser.newContext({ permissions: ["microphone"] });
    const page = await context.newPage(); page.setDefaultTimeout(15_000);
    await signIn(page, "momo");
    await route(page, `/pages/community-admin/index?communityId=${id}&tab=hooks`);
    await role(page, "新建回调").click();
    const announcement = "自动发布公告 " + runId;
    await page.getByLabel("回调名称", { exact: true }).fill(name);
    await chooseDropdown(page.getByRole("combobox", { name: "触发事件" }), "AFTER_POST_PUBLISH");
    await page.locator(".cm-content").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.insertText("community.publishAnnouncement(" + JSON.stringify(announcement) + ")");
    assert(!(await api(`/communities/${id}/announcements`, { token: owner.token })).items.some(({ text }) => text === announcement));
    await role(page, "保存回调").click();
    await role(page, "启用回调").click();
    await page.getByText("确定", { exact: true }).click();
    await page.getByText("回调已启用", { exact: true }).waitFor();
    const hook = (await api(`/communities/${id}/hooks`, { token: owner.token })).find((item) => item.name === name);
    assert.equal(hook.enabled, true);
    await api(`/hooks/${hook.id}`, { token: owner.token, method: "PATCH", data: { version: hook.version - 1, enabled: false }, status: 409 });
    await api(`/hooks/${hook.id}/runs`, { token: demo.token, status: 403 });

    await route(page, `/pages/publish/index?communityId=${id}&sectionId=${section.id}`);
    await page.getByRole("textbox", { name: "给帖子一个清楚的标题" }).fill("录音与涂鸦 " + runId);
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
    await api(`/posts/${data.id}`, { status: 403 });
    const savedPost = await api(`/posts/${data.id}`, { token: demo.token });
    assert.deepEqual(savedPost.attachments.map((item) => item.id), [audio.id, doodle.id]);
    const content = (url, account) => fetch(new URL(url, base), { headers: account ? { Authorization: "Bearer " + account.token } : {} });
    for (const [file, mime] of [[audio, "audio/webm"], [doodle, "image/png"]]) {
      assert.equal((await content(file.url)).status, 404);
      const response = await content(file.url, demo);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), mime);
      assert((await response.arrayBuffer()).byteLength > 0);
    }
    await route(page, `/pages/post-detail/index?id=${data.id}`);
    await page.locator("audio[controls]").first().waitFor();
    console.log("PASS native MediaRecorder → FFmpeg audio → post and Canvas → member-visible PNG");

    const second = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const reader = await second.newPage(); reader.setDefaultTimeout(15_000);
      await signIn(reader, "demo");
      await route(reader, `/pages/post-detail/index?id=${data.id}&comments=1`);
      await role(reader, "写评论").click();
      await reader.getByLabel("发表评论", { exact: true }).fill("公开涂鸦复用结果 " + runId);
      await role(reader, "涂鸦").click();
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
      const copiedUrl = `/api/v1/files/${copied.data.id}/content`;
      assert.equal((await content(copiedUrl, owner)).status, 404);
      const commenting = reader.waitForResponse((r) => new URL(r.url()).pathname === `/api/v1/posts/${data.id}/comments` && r.request().method() === "POST");
      await reader.getByRole("button", { name: /移除 涂鸦-/ }).waitFor();
      await role(reader, "发布评论").click();
      const reply = await (await commenting).json();
      assert.equal(reply.code, 0, reply.message);
      assert.equal(reply.data.comment.status, "PUBLISHED");
      assert.equal(reply.data.comment.liveAttachments[0].id, copied.data.id);
      await reader.getByText("公开涂鸦复用结果 " + runId, { exact: true }).waitFor();
      assert.equal((await content(copiedUrl, owner)).status, 200);
      assert.equal((await content(copiedUrl)).status, 404);
      await route(reader, `/pages/feed/index?communityId=${id}`);
      await reader.getByRole("region", { name: "社区公告" }).getByText(announcement, { exact: false }).waitFor();
    } finally { await second.close(); }
    await route(page, `/pages/community-admin/index?communityId=${id}&tab=hooks`);
    await role(page, name).click();
    await page.getByText(/· 成功 ·/).first().waitFor();
    await role(page, "停用回调").click(); await page.getByText("回调已停用", { exact: true }).waitFor();
    await role(page, "删除回调").click(); await page.getByText("确定", { exact: true }).click();
    await page.getByText("回调已删除", { exact: true }).waitFor();
    assert((await api(`/hooks/${hook.id}/runs`, { token: owner.token })).items.some(item => item.info.status === "SUCCESS"));
    console.log("PASS real hook save, enable, event, announcement, archived logs and access/version checks");
  } finally {
    await browser.close();
    if (temporary) {
      const restored = await api(decoration+'/rollback',{token,data:{...revision(temporary),targetVersionId:initial.currentVersionId,
        operationId:'restore-'+runId,changeSummary:'还原公告验收前版本'}});
      assert.deepEqual(restored.current.document,initial.current.document);
      console.log('PASS 公告验收还原原装修', initial.currentVersionId, restored.currentVersionId);
    }
    const leftover = (await api(`/communities/${id}/hooks`, { token: owner.token })).find(item => item.name === name);
    if (leftover) {
      const disabled = leftover.enabled ? await api(`/hooks/${leftover.id}`, { token: owner.token, method: "PATCH",
        data: { enabled: false, version: leftover.version } }) : leftover;
      await api(`/hooks/${leftover.id}?version=${disabled.version}`, { token: owner.token, method: "DELETE" });
    }
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
