const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdir } = require("node:fs/promises");
const { resolve, join } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const { chromium, expect } = require("@playwright/test");

const base = new URL(process.env.PERFECTLY_LIVE_BASE);
assert.equal(base.hostname, "127.0.0.1");
assert.equal(base.protocol, "http:");
assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, "yes");
const tag = randomUUID().slice(0, 8);
const evidence = resolve(".local/joint-picker-limits", tag);
const button = (root, name) => root.getByRole("button", { name, exact: true });
const pathFor = path => new URL("/api/v1" + path, base);
const filename = (label, index) => label + "-" + String(index).padStart(3, "0") + ".txt";

async function api(path, token, data, method = data ? "POST" : "GET") {
  const upload = data instanceof FormData;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(pathFor(path), {
      redirect: "error", signal: AbortSignal.timeout(20000), method,
      headers: { ...(token && { Authorization: "Bearer " + token }), ...(data && !upload && { "Content-Type": "application/json" }) },
      body: upload ? data : JSON.stringify(data),
    });
    const result = await response.json();
    if (upload && response.status === 429 && attempt < 3) {
      await pause(1000 * (Number(response.headers.get("Retry-After")) || 1));
      continue;
    }
    const detail = [method, path, response.status, result.message, "#" + result.requestId].join(" ");
    assert(response.ok && result.code === 0, detail);
    if (!upload) console.log(detail);
    return result.data;
  }
}

// Reuse a complete or interrupted fixture. Only missing files are uploaded.
async function prepare() {
  assert.equal((await api("/health")).disposableAcceptanceDatabase, true);
  const login = username => api("/auth/login", null, { username, password: "demo12345" });
  const owner = await login("momo");
  const token = owner.token;
  const previous = process.env.PICKER_COMMUNITY_ID;
  if (previous) assert.match(previous, /^[1-9]\d*$/);
  const community = previous ? await api("/communities/" + previous, token) : await api("/communities", (await login("admin")).token, {
    name: "附件名额验收 " + tag, slug: "picker-limits-" + tag, ownerId: owner.user.id, joinApprovalRequired: false,
  });
  assert.match(community.slug, /^picker-limits-[a-f0-9]{8}$/);
  const root = "/communities/" + community.id;
  console.log("PICKER_COMMUNITY_ID=" + community.id, "run", tag);
  for (const scope of ["CONTENT", "CLOUD"]) await api(root + "/moderation?scope=" + scope, token, { mode: "PASS" }, "PUT");
  const drive = root + "/drive";
  const listing = await api(drive, token);
  let uploaded = 0;
  const folder = async (name, prefix, count) => {
    const entry = listing.items.find(item => item.name === name) ?? await api(drive + "/folders", token, { name, parentId: listing.path[0].id });
    const list = async () => (await api(drive + "?pageSize=100&folderId=" + entry.id, token)).items.map(row => row.file);
    const existing = await list();
    const names = Array.from({ length: count }, (_, i) => filename(prefix, i + 1));
    for (const file of names) {
      if (existing.some(item => item.name === file)) continue;
      const data = new FormData();
      data.set("communityId", String(community.id));
      data.set("purpose", "CLOUD");
      data.set("folderId", entry.id);
      data.set("uploadId", randomUUID());
      data.set("file", new Blob([file], { type: "text/plain" }), file);
      const result = await api("/files", token, data);
      assert.equal(result.status, "READY", result.error);
      assert.equal(result.reviewStatus, "PUBLISHED");
      uploaded++;
      if (uploaded % 20 === 0) console.log("Prepared", uploaded);
      await pause(75);
    }
    const files = await list();
    assert.deepEqual(files.map(item => item.name), names);
    assert(files.every(item => item.available && item.size === item.name.length));
    return { name, files };
  };
  const first = await folder("已有附件目录", "a", 2);
  const batch = await folder("批量引用目录", "b", 100);
  const all = [...first.files, ...batch.files];
  assert.equal(new Set(all.map(file => file.id)).size, 102);
  const quota = async () => (await api(drive, token)).quota.usedBytes;
  assert.equal(await quota(), all.reduce((sum, file) => sum + file.size, 0));
  console.log("Fixture ready", { uploaded, reused: all.length - uploaded });
  return { community, root, token, first, batch, quota };
}

const route = (page, path, query) => page.goto(base.origin + "/#/pages/" + path + "/index?" + new URLSearchParams(query));
async function openEditor(page, data, kind, label) {
  const { community, root, token } = data;
  const location = { communityId: community.id, sectionId: community.sections[0].id };
  if (kind === "post") {
    await route(page, "publish", location);
    const title = page.locator('input[placeholder="给帖子一个清楚的标题"]');
    await title.fill(label);
    return { path: "/posts", title, body: page.getByLabel("正文", { exact: true }), submit: button(page.locator(".publish-footer"), "发布帖子") };
  }
  if (kind === "comment") {
    const post = await api("/posts", token, { ...location, title: "评论入口" + label, body: "评论附件验收" });
    await route(page, "post-detail", { id: post.id });
    await button(page, "写评论").click();
    return { path: "/posts/" + post.id + "/comments", body: page.getByLabel("发表评论", { exact: true }), submit: button(page, "发布评论") };
  }
  const directory = await api(root + "/channel-directory", token);
  const channel = await api(root + "/channels", token, { kind: "TEXT", name: label, groupId: directory.groups[0].id, memberOnly: true });
  await route(page, "channels", { communityId: community.id });
  const drawer = button(page, "展开频道列表");
  await drawer.or(button(page, label)).first().waitFor();
  if (await drawer.isVisible()) await drawer.click();
  await button(page, label).click();
  await page.getByRole("heading", { name: label, exact: true }).waitFor();
  await page.getByText(/实时连接 · 在线/).waitFor();
  return { path: root + "/channels/" + channel.id + "/messages", body: page.getByLabel("文字消息", { exact: true }), submit: button(page, "发送") };
}

async function exercise(page, data, kind, width) {
  const label = kind + "-" + width + "-" + tag;
  const limit = kind === "post" ? 100 : 20;
  const editor = await openEditor(page, data, kind, label);
  const draft = "取消前保留的正文 " + label;
  await editor.body.fill(draft);
  const dialog = page.getByRole("dialog", { name: "从社区云盘选择", exact: true });
  const listing = dialog.getByRole("region", { name: "可引用云盘文件" });
  const trigger = button(page, "从社区云盘选择");
  const current = page.locator(".attachment-item__name");
  const checkbox = file => listing.getByRole("checkbox", { name: "引用 " + file.name, exact: true });
  const confirm = button(dialog, "确认引用");
  const selected = (count, left) => expect(dialog.locator(".drive-footer")).toContainText("已选" + count + "项 · 可再添加" + left + "项");
  const enter = async folder => {
    const row = button(listing, folder.name);
    await row.waitFor();
    await row.press("Enter");
    await checkbox(folder.files[0]).waitFor();
  };
  const showTools = async () => {
    const panel = button(page, "云盘文件");
    if (kind === "channel" && !(await panel.isVisible())) await page.getByRole("button", { name: /^附件工具/ }).click();
    if (!await trigger.isVisible()) await panel.click();
  };
  const [spare, existing] = data.first.files;
  const batch = data.batch.files;
  const open = async alreadyAttached => {
    await showTools();
    await trigger.click();
    await enter(data.first);
    await expect(confirm).toBeDisabled();
    await expect(checkbox(spare)).not.toBeChecked();
    await expect(checkbox(existing)).toHaveCount(alreadyAttached ? 0 : 1);
    await expect(dialog.locator(".drive-footer")).toContainText("可再添加" + (alreadyAttached ? limit - 1 : limit) + "项");
  };
  const toBatch = async () => {
    await button(dialog, "上一级").click();
    await enter(data.batch);
    await expect(checkbox(batch[0])).not.toBeChecked();
  };
  const checkDraft = async files => {
    await expect(dialog).toHaveCount(0, { timeout: 60000 });
    await expect(editor.body).toHaveValue(draft);
    if (editor.title) await expect(editor.title).toHaveValue(label);
    await expect(current).toHaveText(files.map(file => file.name));
  };
  const screenshot = step => page.screenshot({ path: join(evidence, label + "-" + step + ".png"), animations: "disabled" });
  const verified = [], uploads = [], writes = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && path === "/api/v1/files") uploads.push(path);
    if (request.method() === "POST" && path === pathFor(editor.path).pathname) writes.push(request);
    if (request.method() === "GET" && /^\/api\/v1\/files\/[0-9a-f-]{36}$/.test(path)) verified.push(path.split("/").at(-1));
  });

  // Keep one confirmed file in the draft before selecting, then discarding, two other files.
  await open(false);
  await checkbox(existing).check();
  await selected(1, limit - 1);
  await confirm.click();
  await checkDraft([existing]);
  await open(true);
  await checkbox(spare).check();
  await toBatch();
  await checkbox(batch[0]).check();
  await selected(2, limit - 3);
  await button(dialog, "关闭").click();
  await checkDraft([existing]);
  assert.deepEqual(verified, [existing.id]);
  assert.equal(writes.length, 0);
  await screenshot("cancelled");

  await open(true);
  await toBatch();
  await expect(confirm).toBeDisabled();
  const rows = listing.getByRole("checkbox", { name: /^引用 / });
  const selectPage = listing.getByRole("checkbox", { name: "选择当前页" });
  let count = 0, pages = 0;
  // The final page contains one file more than the remaining allowance.
  while (count < limit - 1) {
    await checkbox(batch[count]).waitFor();
    const visible = await rows.count();
    assert(visible > 0);
    const allowed = Math.min(limit - 1 - count, visible);
    await selectPage.click();
    await selected(count + allowed, limit - 1 - count - allowed);
    await expect(listing.locator('li input[type="checkbox"]:checked')).toHaveCount(allowed);
    count += allowed;
    pages++;
    if (count < limit - 1) await button(listing, "下一页").click();
  }
  const overflow = checkbox(batch[limit - 1]);
  await expect(overflow).not.toBeChecked();
  await overflow.click();
  await expect(overflow).not.toBeChecked();
  await selected(limit - 1, 0);
  await expect(selectPage).not.toBeChecked();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  await screenshot("limit");
  await confirm.click();
  const additions = batch.slice(0, limit - 1);
  const combined = [existing, ...additions];
  await checkDraft(combined);
  assert.deepEqual(verified, combined.map(item => item.id));
  await showTools();
  await expect(trigger).toBeDisabled();

  // Releasing a slot must make the removed file selectable again. Re-append it last
  // so a server that sorts by file name instead of selection order fails the check.
  await button(page, "移除 " + existing.name).click();
  await checkDraft(additions);
  await showTools();
  await expect(trigger).toBeEnabled();
  await trigger.click();
  await enter(data.first);
  await expect(dialog.locator(".drive-footer")).toContainText("可再添加1项");
  await checkbox(existing).check();
  await selected(1, 0);
  await confirm.click();
  const expected = [...additions, existing];
  const ids = expected.map(file => file.id);
  await checkDraft(expected);
  assert.deepEqual(verified, [existing.id, ...ids]);
  await showTools();
  await expect(trigger).toBeDisabled();
  await page.getByLabel("图片", { exact: true }).setInputFiles(resolve(__dirname, "../fixtures/sample-image.png"));
  await expect(page.getByText("最多 " + limit + " 个附件", { exact: true })).toBeVisible();
  await checkDraft(expected);
  await screenshot("full");
  assert.equal(writes.length, 0);
  const submitting = page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === pathFor(editor.path).pathname);
  await editor.submit.click();
  const response = await submitting;
  const result = await response.json();
  assert.equal(response.status(), 201, result.message);
  assert.equal(result.code, 0, result.message);
  assert.equal(writes.length, 1);
  const payload = response.request().postDataJSON();
  assert.deepEqual(payload.fileIds, ids);
  assert.equal(payload.body, draft);
  if (editor.title) assert.equal(payload.title, label);
  const saved = result.data.comment ?? result.data;
  const attachments = result.data.comment ? saved.liveAttachments : saved.attachments;
  assert.deepEqual(attachments.map(item => item.id), ids);
  const path = kind === "post" ? editor.path + "/" + saved.id : editor.path.replace(/\/comments$/, "/discussion");
  const stored = await api(path, data.token);
  const record = kind === "post" ? stored : stored.items.find(item => item.id === saved.id);
  assert.equal(record.body, draft);
  assert.deepEqual((record.liveAttachments ?? record.attachments).map(item => item.id), ids);
  assert.deepEqual(uploads, []);
  assert.deepEqual(errors, []);
  console.log("PASS A12", label, "limit", limit, "pages", pages, "verified", verified.length,
    "uploads", uploads.length, "saved", saved.id, "requestId", result.requestId);
}

async function main() {
  const data = await prepare();
  await mkdir(evidence, { recursive: true });
  const initial = await data.quota();
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  try {
    console.log("Chromium", browser.version());
    const context = await browser.newContext();
    const login = await context.newPage();
    await route(login, "login", {});
    await login.getByLabel("用户名", { exact: true }).fill("momo");
    await login.getByLabel("密码", { exact: true }).fill("demo12345");
    await login.locator(".auth-submit").click();
    await login.getByRole("button", { name: /^个人中心，/ }).first().waitFor();
    await login.close();
    const failures = [];
    for (const width of [375, 768, 1440]) for (const kind of ["post", "comment", "channel"]) {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      try { await exercise(page, data, kind, width); }
      catch (error) {
        console.error("FAIL A12", width, kind, error);
        failures.push(width + "-" + kind);
        await page.screenshot({ path: join(evidence, width + "-" + kind + "-error.png") });
      } finally { await page.close(); }
    }
    assert.equal(await data.quota(), initial);
    assert.deepEqual(failures, []);
    console.log("PASS A12 unchanged drive usage", initial, "bytes, evidence", evidence);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
