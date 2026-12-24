const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { openAsBlob } = require("node:fs");
const { mkdir, readFile, truncate, writeFile } = require("node:fs/promises");
const { createRequire } = require("node:module");
const { join, resolve } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium, expect } = require("@playwright/test");

const origin = new URL(process.env.PERFECTLY_LIVE_BASE ?? "http://127.0.0.1:10193");
const evidence = resolve(process.env.JOINT_DRIVE_EVIDENCE ?? ".local/joint-drive-verification");
const mib = 1024 ** 2;
const maxBytes = 10 * 1024 ** 3;
const timeout = 25_000;
const uiTimeout = 8_000;

async function api(path, { token, method = "GET", data, status = method === "POST" ? 201 : 200 } = {}) {
  const form = data instanceof FormData;
  const response = await fetch(new URL("/api/v1" + path, origin), {
    method, signal: AbortSignal.timeout(timeout),
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(data && !form ? { "Content-Type": "application/json" } : {}) },
    body: form ? data : JSON.stringify(data),
  });
  const result = await response.json();
  const context = method + " " + path + " " + response.status + " " + result.message + " #" + result.requestId;
  console.log(context);
  assert.equal(response.status, status, context);
  assert.equal(result.code, status < 400 ? 0 : status, context);
  return result.data;
}

const login = username => api("/auth/login", { method: "POST", data: { username, password: "demo12345" } });
const post = (path, token, data, status) => api(path, { token, method: "POST", data, status });
const put = (path, token, data, status) => api(path, { token, method: "PUT", data, status });
const patch = (path, token, data, status) => api(path, { token, method: "PATCH", data, status });
const drop = (path, token, status, data) => api(path, { token, method: "DELETE", data, status });
const screenshot = (page, name) => page.screenshot({ path: join(evidence, name + ".png"), animations: "disabled" });
const loc = (page, route, params = {}) => page.goto(new URL("/#/pages/" + route + "/index?" + new URLSearchParams(params), origin).href);

async function community(actors, suffix, approval = false) {
  const token = actors.owner.token;
  const slug = "drive-check-" + suffix + "-" + randomUUID().slice(0, 8);
  const { id } = await post("/communities", actors.admin.token, { name: "云盘验收 " + slug, slug,
    ownerId: actors.owner.user.id, joinApprovalRequired: approval });
  const root = "/communities/" + id;
  const drive = root + "/drive";
  const d = await api(drive, { token });
  assert.equal(d.path.length, 1);
  const folderId = d.path[0].id;
  return { id, slug, root, drive, token, folderId, sectionId: (await api(root, { token })).sections[0].id };
}

async function joinMember(c, actor, approval = false) {
  const result = await post(c.root + "/join", actor.token, {});
  if (!approval) return;
  assert.equal(result.joinRequest.status, "PENDING");
  await post(c.root + "/join-requests/" + result.joinRequest.id + "/review", c.token, { status: "APPROVED" });
}

const folder = (c, name, token = c.token, parentId = c.folderId, status) => post(c.drive + "/folders", token, { name, parentId }, status);
const files = (c, folderId = c.folderId, token = c.token) => api(c.drive + "?folderId=" + folderId, { token });

async function sendFile(c, name, bytes, { token = c.token, folderId = c.folderId, type = "text/plain", purpose = "CLOUD", status } = {}) {
  const data = new FormData();
  data.set("communityId", String(c.id));
  data.set("purpose", purpose);
  if (purpose === "CLOUD") data.set("folderId", folderId);
  data.set("file", bytes instanceof Blob ? bytes : new Blob([bytes], { type }), name);
  for (let attempt = 0; ; attempt += 1) {
    await delay(180);
    const response = await fetch(new URL("/api/v1/files", origin), {
      method: "POST", body: data, headers: { Authorization: "Bearer " + token }, signal: AbortSignal.timeout(60_000),
    });
    const result = await response.json();
    if (response.status === 429 && attempt < 2) { await delay(500); continue; }
    console.log("POST /files", name, response.status, result.requestId);
    assert.equal(response.status, status ?? 201, result.message);
    return result.data;
  }
}

function serveBody(token, path, status = 200) {
  return fetch(new URL("/api/v1" + path, origin), { headers: { Authorization: "Bearer " + token } }).then(async response => {
    assert.equal(response.status, status);
    return response.text();
  });
}

async function permissions(actors) {
  const c = await community(actors, "permissions", true);
  const { owner, member, outsider, admin } = actors;
  await joinMember(c, member, true);
  const policy = c.drive + "/folders/" + c.folderId + "/policy";
  const create = (name, who, status) => folder(c, name, who.token, c.folderId, status);
  await create("默认成员禁建", member, 403);
  const candidates = await api("/users/search?keyword=newbie&driveCommunityId=" + c.id, { token: owner.token });
  assert.ok(candidates.items.some(user => user.id === outsider.user.id));
  for (const keyword of ["admin", "momo"]) {
    assert.equal((await api("/users/search?keyword=" + keyword + "&driveCommunityId=" + c.id, { token: owner.token })).total, 0);
  }
  await put(policy, owner.token, { mode: "SELECTED_USERS", userIds: [member.user.id, outsider.user.id] });
  await api(policy, { token: member.token, status: 403 });
  await put(policy, member.token, { mode: "ALL_MEMBERS", userIds: [] }, 403);
  await create("未加入", outsider, 403);
  const pending = await post(c.root + "/join", outsider.token, {});
  assert.equal(pending.joinRequest.status, "PENDING");
  await create("待审批", outsider, 403);
  await post(c.root + "/join-requests/" + pending.joinRequest.id + "/review", owner.token, { status: "APPROVED" });
  await create("审批后可建", outsider, 201);
  const target = await create("成员甲创建", member, 201);
  await folder(c, "子目录默认禁建", member.token, target.id, 403);
  const first = await sendFile(c, "留档.txt", "成员乙文件", { token: outsider.token, folderId: target.id });
  const row = (await files(c, target.id)).items.find(entry => entry.type === "FILE" && entry.file.id === first.id);
  assert.equal(row.owner.id, outsider.user.id);
  await patch(c.drive + "/entries/" + target.id, member.token, { name: "改不了" }, 403);
  await drop("/files/" + first.id, member.token, 403);
  await patch(c.drive + "/entries/" + row.id, member.token, { name: "也改不了.txt" }, 403);
  const postData = await post("/posts", member.token, { communityId: c.id, sectionId: c.sectionId, title: "跨成员云盘引用", fileIds: [first.id] });
  const ticket = await api("/files/" + first.id + "/access", { token: outsider.token });
  await post(c.root + "/leave", outsider.token, {});
  await create("退出后", outsider, 403);
  await drop("/files/" + first.id, outsider.token, 403);
  assert.equal((await fetch(new URL(ticket.url, origin))).status, 404);
  assert.equal(await serveBody(owner.token, "/files/" + first.id + "/download"), "成员乙文件");
  await joinMember(c, outsider, true);
  await create("再加入", outsider, 201);
  await patch(c.drive + "/entries/" + row.id, outsider.token, { name: "回归后改名.txt" });
  const postAfter = await api("/posts/" + postData.id, { token: member.token });
  assert.deepEqual(postAfter.attachments.map(file => [file.id, file.name]), [[first.id, "回归后改名.txt"]]);
  await put(policy, owner.token, { mode: "SELECTED_USERS", userIds: [member.user.id] });
  await create("撤权后禁建", outsider, 403);
  await api(c.drive, { token: admin.token, status: 403 });
  await api(c.drive, { status: 401 });
  console.log("PASS A02/A03/A04/A10", c.id, "预授权、审批、离开重入、撤权及归属隔离");
  return c;
}

async function fillQuota(c, url, available = 1) {
  const dbUrl = new URL(url);
  assert.equal(dbUrl.hostname, "127.0.0.1");
  assert.match(dbUrl.pathname, /^\/perfectly_test_[a-z0-9_]+$/);
  const server = resolve(__dirname, "../../../server");
  const { PrismaMariaDb } = createRequire(join(server,"package.json"))("@prisma/adapter-mariadb");
  const { PrismaClient } = require(join(server,"dist/src/generated/prisma/client.js"));
  const db = new PrismaClient({ adapter: new PrismaMariaDb(url) });
  try {
    const source = await db.community.findUnique({ where: { slug: c.slug } });
    assert.equal(source?.id, c.id);
    const staged = [];
    for (let left = maxBytes - available; left > 0;) {
      const size = Math.min(left, 200 * mib);
      staged.push({ id: randomUUID(), name: "容量夹具-" + (staged.length + 1), communityId: c.id,
        uploaderId: source.ownerId, size, mimeType: "text/plain", kind: "FILE", status: "READY", shared: true, reviewStatus: "PUBLISHED" });
      left -= size;
    }
    await db.driveFile.createMany({ data: staged });
  } finally { await db.$disconnect(); }
}

async function capacity(actors, directory) {
  const c = await community(actors, "capacity");
  const token = c.token;
  const boundaryPath = join(directory, "boundary.txt");
  await writeFile(boundaryPath, "x");
  await put(c.root + "/moderation?scope=CLOUD", token, { mode: "PASS" });
  await truncate(boundaryPath, 200 * mib);
  const boundary = await sendFile(c, "恰好200MiB.txt", await openAsBlob(boundaryPath, { type: "text/plain" }));
  assert.equal(boundary.size, 200 * mib);
  await drop("/files/" + boundary.id, token, 200);
  await truncate(boundaryPath, 200 * mib + 1);
  await sendFile(c, "超出一字节.txt", await openAsBlob(boundaryPath, { type: "text/plain" }), { status: 413 });
  console.log("PASS A07 单文件200MiB可通过、多1字节返回413", c.id);

  await fillQuota(c, process.env.DRIVE_TEST_DATABASE_URL);
  const quota = async () => (await files(c)).quota.usedBytes;
  assert.equal(await quota(), maxBytes - 1);
  await sendFile(c, "超余额一字节.txt", "12", { status: 409 });
  const exact = await sendFile(c, "填满最后一个字节.txt", "1");
  assert.equal(await quota(), maxBytes);
  await sendFile(c, "空间已满拒绝.txt", "a", { status: 409 });
  const png = await readFile(resolve(__dirname, "../fixtures/sample-image.png"));
  const direct = await sendFile(c, "普通帖子.png", png, { type: "image/png", purpose: "POST" });
  const channelFile = await sendFile(c, "普通频道.png", png, { type: "image/png", purpose: "CHANNEL" });
  const content = await post("/posts", token, { communityId: c.id, sectionId: c.sectionId, title: "满额后的普通直传", fileIds: [direct.id, exact.id] });
  assert.deepEqual(content.attachments.map(file => file.id), [direct.id, exact.id]);
  await patch("/posts/" + content.id, token, { fileIds: [direct.id] });
  const group = await post(c.root + "/channel-groups", token, { name: "直传验证" });
  const channel = await post(c.root + "/channels", token, { groupId: group.id, kind: "TEXT", name: "普通频道附件" });
  const message = await post(c.root + "/channels/" + channel.id + "/messages", token, { body: "满额后的频道直传", fileIds: [channelFile.id] });
  assert.deepEqual(message.attachments.map(file => file.id), [channelFile.id]);
  assert.equal(await quota(), maxBytes);
  console.log("PASS A09/A11 10GiB恰好填满、超1字节拒绝，帖文和频道直传仍成功，解绑不改容量", c.id);
}

const button = (root, name) => root.getByRole("button", { name, exact: true });
const visible = target => expect(target).toBeVisible({ timeout: uiTimeout });
const browse = (page, c) => loc(page, "community-files", { communityId: c.id });
const enterFolder = async (root, name) => {
  const target = button(root, name);
  await visible(target);
  await target.press("Enter");
};

async function signIn(page, username) {
  await loc(page, "login");
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await visible(page.getByRole("button", { name: /^个人中心，/ }).first());
}

async function uploadQueue(page, c) {
  const source = await folder(c, "队列源目录");
  const target = await folder(c, "队列目标目录");
  const oversized = join(evidence, "boundary.txt");
  await writeFile(oversized, "x");
  await truncate(oversized, 200 * mib + 1);
  const firstFile = join(evidence, "队列首项.txt");
  const secondFile = join(evidence, "队列取消后重试.txt");
  await Promise.all([writeFile(firstFile, "first"), writeFile(secondFile, "second")]);
  await browse(page, c);
  await enterFolder(page.getByRole("region", { name: "云盘文件" }), source.name);
  await visible(page.getByText("当前没有文件", { exact: true }));
  let release;
  let firstRequest;
  const hold = new Promise(resolveHold => { release = resolveHold; });
  const uploadPath = "**/api/v1/files";
  const pauseFirst = route => { firstRequest = hold.then(() => route.continue()); return firstRequest; };
  await page.route(uploadPath, pauseFirst, { times: 1 });
  const upload = page.getByLabel("上传云盘文件", { exact: true });
  const tasks = page.getByRole("complementary", { name: "上传任务" });
  const task = name => tasks.getByRole("listitem").filter({ hasText: name });
  try {
    await upload.setInputFiles([firstFile, secondFile, oversized]);
    await visible(tasks);
    await visible(task("队列首项.txt").getByText(/正在上传/));
    await visible(task("boundary.txt").getByText("单文件最多200 MiB"));
    const cancelled = task("队列取消后重试.txt");
    await visible(cancelled.getByText(/等待上传/));
    await button(cancelled, "取消").click();
    await visible(cancelled.getByText(/已取消/));
    await button(page, "上一级").click();
    await enterFolder(page.getByRole("region", { name: "云盘文件" }), target.name);
    await button(cancelled, "重试").click();
    release();
    await visible(task("队列首项.txt").getByText(/队列源目录 · 上传成功/));
    await visible(cancelled.getByText(/队列源目录 · 上传成功/));
    await visible(page.getByText("当前没有文件", { exact: true }));
    const listed = await files(c, source.id);
    assert.deepEqual(listed.items.map(item => item.name).sort(), ["队列取消后重试.txt", "队列首项.txt"].sort());
    assert.equal((await files(c, target.id)).total, 0);
    await screenshot(page, "queue-after-switch");
    console.log("PASS A07 H5 队列超限、取消、重试和原目标目录", c.id);
  } finally { release(); await firstRequest; await page.unroute(uploadPath, pauseFirst); }
}

async function picker(page, c, actors, other) {
  const [left, right] = await Promise.all([folder(c, "引用甲目录"), folder(c, "引用乙目录")]);
  const first = await sendFile(c, "甲附件.txt", "A", { folderId: left.id });
  const second = await sendFile(c, "乙附件.txt", "B", { folderId: right.id });
  const foreign = await sendFile(other, "跨社区.txt", "C");
  const group = await post(c.root + "/channel-groups", c.token, { name: "选择器分组" });
  const channel = await post(c.root + "/channels", c.token, { groupId: group.id, kind: "TEXT", name: "选择器频道" });
  await joinMember(c, actors.member);
  const title = "跨目录选择器验收";
  const postBody = { communityId: c.id, sectionId: c.sectionId, title };
  const oversized = count => Array.from({ length: count }, randomUUID);
  await post("/posts", c.token, { ...postBody, fileIds: oversized(101) }, 400);
  const messageRoute = c.root + "/channels/" + channel.id + "/messages";
  await post(messageRoute, c.token, { body: "上限", fileIds: oversized(21) }, 400);
  const anchor = await post("/posts", c.token, { ...postBody, title: "引用验收锚点", body: "供评论选择器验证" });
  const commentRoute = "/posts/" + anchor.id + "/comments";
  await post(commentRoute, c.token, { body: "上限", fileIds: oversized(21) }, 400);
  await post("/posts", c.token, { ...postBody, fileIds: [foreign.id] }, 400);
  await put(c.root + "/moderation?scope=CLOUD", c.token, { mode: "MANUAL" });
  const pending = await sendFile(c, "本人待审.txt", "pending");
  assert.equal(pending.reviewStatus, "PENDING");
  await post("/posts", actors.member.token, { ...postBody, fileIds: [pending.id] }, 403);
  const pendingPost = await post("/posts", c.token, { ...postBody, title: "本人待审引用", fileIds: [pending.id] });
  assert.deepEqual(pendingPost.attachments.map(item => item.id), [pending.id]);
  console.log("PASS A12 API 待审归属、跨社区拒绝与三处数量上限", c.id);

  const dialog = page.getByRole("dialog");
  const pickerFiles = dialog.getByRole("region", { name: "可引用云盘文件" });
  const open = () => button(page, "从社区云盘选择").click();
  const check = name => dialog.getByRole("checkbox", { name: "引用 " + name, exact: true }).check();
  const choose = async (cancelFirst = false) => {
    await open();
    await enterFolder(pickerFiles, right.name);
    await check("乙附件.txt");
    if (cancelFirst) {
      await button(dialog, "关闭").click();
      await expect(dialog).toHaveCount(0);
      await open();
      await visible(dialog.getByRole("checkbox", { name: "引用 本人待审.txt", exact: true }));
      await enterFolder(pickerFiles, right.name);
      const checkbox = dialog.getByRole("checkbox", { name: "引用 乙附件.txt", exact: true });
      await expect(checkbox).not.toBeChecked();
      await checkbox.check();
    }
    await button(dialog, "上一级").click();
    await enterFolder(pickerFiles, left.name);
    await check("甲附件.txt");
    await button(dialog, "确认引用").click();
    await expect(dialog).toHaveCount(0);
  };
  const results = [];
  const attempt = async (label, run) => {
    try { await run(); console.log("PASS A12 H5", label, c.id); }
    catch (error) { console.error("FAIL A12 H5", label, error); results.push(label); }
  };
  const submitted = path => page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1" + path && response.request().method() === "POST", { timeout });
  const expectOrder = async result => {
    const response = await result;
    assert.equal(response.status(), 201);
    const orderedIds = [second.id, first.id];
    assert.deepEqual(response.request().postDataJSON().fileIds, orderedIds);
    const { data } = await response.json();
    const attachments = data.comment ? data.comment.liveAttachments : data.attachments;
    assert.deepEqual(attachments.map(item => item.id), orderedIds);
  };
  const unexpectedUploads = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/files") unexpectedUploads.push(request.url());
  });
  await attempt("发帖跨目录、取消与已有附件排除", async () => {
    await loc(page, "publish", postBody);
    await button(page, "云盘文件").click();
    await choose(true);
    if (!await button(page, "从社区云盘选择").isVisible()) await button(page, "云盘文件").click();
    await open();
    await enterFolder(pickerFiles, right.name);
    await expect(dialog.getByRole("checkbox", { name: "引用 乙附件.txt", exact: true })).toHaveCount(0);
    await button(dialog, "关闭").click();
    await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill(title);
    const result = submitted("/posts");
    await button(page.locator(".publish-footer"), "发布帖子").click();
    await expectOrder(result);
  });
  await attempt("评论跨目录和顺序", async () => {
    await loc(page, "post-detail", { id: anchor.id });
    await button(page, "写评论").click();
    await page.getByLabel("发表评论", { exact: true }).fill("评论跨目录");
    await button(page, "云盘文件").click();
    await choose();
    const result = submitted(commentRoute);
    await button(page, "发布评论").click();
    await expectOrder(result);
  });
  await attempt("频道跨目录和顺序", async () => {
    await loc(page, "channels", { communityId: c.id });
    await button(page, channel.name).click();
    await visible(page.getByText(/实时连接 · 在线/));
    await page.getByLabel("文字消息", { exact: true }).fill("频道跨目录");
    await button(page, "云盘文件").click();
    await choose();
    const result = submitted(messageRoute);
    await button(page, "发送").click();
    await expectOrder(result);
  });
  assert.deepEqual(unexpectedUploads, []);
  assert.deepEqual(results, []);
}

async function layout(page, c, other) {
  let parent = c.folderId;
  const names = [];
  for (let depth = 1; depth <= 5; depth++) {
    const name = "深目录第" + depth + "级" + "目录名称".repeat(4);
    const nested = await folder(c, name, c.token, parent);
    names.push(name);
    parent = nested.id;
  }
  const filename = "长文件名称".repeat(17) + ".txt";
  await sendFile(c, filename, "layout", { folderId: parent });
  const region = page.getByRole("region", { name: "云盘文件" });
  const errors = [];
  for (const width of [375, 768, 1440]) {
    try {
      await page.setViewportSize({ width, height: 900 });
      const requestPath = url => url.pathname === "/api/v1" + c.drive;
      await page.route(requestPath, route => route.abort(), { times: 1 });
      await browse(page, c);
      await button(page, "重试").click();
      for (const name of names) await enterFolder(region, name);
      await visible(button(region, filename));
      await visible(region.getByLabel("中间目录", { exact: true }));
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      assert.equal(scrollWidth, width);
      await screenshot(page, "deep-path-" + width);
      await button(region, "更多 " + filename).click();
      await visible(page.getByRole("dialog"));
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      const drawer = button(page, "目录导航");
      if (await drawer.isVisible()) {
        await drawer.click();
        await visible(button(page, "关闭目录"));
        const scrim = button(page, "关闭目录");
        const bounds = await scrim.boundingBox();
        await scrim.click({ position: { x: bounds.width - 12, y: 40 } });
        await expect(scrim).toHaveCount(0);
      }
      const search = region.getByRole("textbox", { name: "搜索云盘文件" });
      await search.fill("没有匹配的文件987654321");
      await search.press("Enter");
      await visible(page.getByText("没有符合条件的项目", { exact: true }));
      await browse(page, other);
      await visible(page.getByText("当前没有文件", { exact: true }));
      await expect(region.getByRole("textbox", { name: "搜索云盘文件" })).toHaveValue("");
      console.log("PASS A15 H5", width, "scrollWidth", scrollWidth, "目录、空状态、菜单、网络重试、切社区");
    } catch (error) { console.error("FAIL A15 H5", width, error); errors.push(width); }
  }
  await loc(page, "profile");
  const logout = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/auth/logout");
  await button(page, "退出登录").click();
  assert.ok((await logout).ok());
  await browse(page, c);
  await visible(button(page, "登录后加入"));
  await signIn(page, "newbie");
  await browse(page, c);
  await visible(button(page, "加入社区"));
  await expect(region).toHaveCount(0);
  await screenshot(page, "after-account-switch");
  console.log("PASS A15 H5 切换未加入账号后不显示原目录和私有状态", c.id);
  assert.deepEqual(errors, []);
}

async function browserChecks(actors) {
  const browser = await chromium.launch();
  const errors = [];
  try {
    console.log("Chromium", browser.version());
    for (const [label, run] of [["queue", uploadQueue], ["picker", picker], ["layout", layout]]) {
      if (process.env.DRIVE_BROWSER_CASE && process.env.DRIVE_BROWSER_CASE !== label) continue;
      const c = await community(actors, label);
      await put(c.root + "/moderation?scope=CLOUD", c.token, { mode: "PASS" });
      const other = label === "queue" ? null : await community(actors, label + "-other");
      if (label === "picker") await put(other.root + "/moderation?scope=CLOUD", other.token, { mode: "PASS" });
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      page.setDefaultTimeout(uiTimeout);
      try {
        await signIn(page, "momo");
        await (label === "layout" ? run(page, c, other) : run(page, c, actors, other));
      } catch (error) { console.error("FAIL", label, error); errors.push(label); }
      finally { await page.close(); }
    }
  } finally { await browser.close(); }
  assert.deepEqual(errors, []);
}

async function main() {
  assert.equal(origin.hostname, "127.0.0.1");
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, "yes");
  assert.equal((await api("/health")).disposableAcceptanceDatabase, true);
  await mkdir(evidence, { recursive: true });
  const [owner, member, outsider, admin] = await Promise.all(["momo", "demo", "newbie", "admin"].map(login));
  const actors = { owner, member, outsider, admin };
  const only = process.env.DRIVE_VERIFY_CASE;
  if (!only || only === "permissions") await permissions(actors);
  if (!only || only === "capacity") await capacity(actors, evidence);
  if (!only || only === "browser") await browserChecks(actors);
}

module.exports = { api, login, community, joinMember, files, fillQuota, sendFile, signIn, browse, put, post, patch, maxBytes };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
