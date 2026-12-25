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
  return fetch(new URL("/api/v1" + path, origin), { headers: token ? { Authorization: "Bearer " + token } : {} }).then(async response => {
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
const driveRegion = page => page.getByRole("region", { name: "云盘文件", exact: true });
const setCloudModeration = (c, mode) => put(c.root + "/moderation?scope=CLOUD", c.token, { mode });
const filePath = file => "/files/" + file.id;
const review = (c, file, verdict, reason, status) => post("/moderation/" + file.moderationId + "/review", c.token,
  { targetType: "FILE", verdict, reason }, status);
const marker = () => Promise.withResolvers();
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

async function independentPolicy(actors) {
  const c = await community(actors, "policy");
  const { member } = actors;
  await joinMember(c, member);
  await setCloudModeration(c, "PASS");
  const child = await folder(c, "下级独立授权");
  const policy = id => c.drive + "/folders/" + id + "/policy";
  await folder(c, "根目录禁止成员建", member.token, c.folderId, 403);
  const uploaded = await sendFile(c, "根目录成员仍可传.txt", "member root", { token: member.token });
  assert.equal(uploaded.reviewStatus, "PUBLISHED");
  await put(policy(child.id), c.token, { mode: "ALL_MEMBERS", userIds: [] });
  const grandchild = await folder(c, "成员子目录", member.token, child.id);
  await folder(c, "三级默认禁建", member.token, grandchild.id, 403);
  await put(policy(c.folderId), c.token, { mode: "SELECTED_USERS", userIds: [member.user.id] });
  await folder(c, "父级授权后可建", member.token);
  assert.deepEqual(await api(policy(child.id), { token: c.token }), { mode: "ALL_MEMBERS", userIds: [] });
  await put(policy(c.folderId), c.token, { mode: "ADMIN_ONLY", userIds: [] });
  await folder(c, "父级撤回后禁建", member.token, c.folderId, 403);
  await folder(c, "下级许可仍生效", member.token, child.id);
  await folder(c, "管理员仍可在三级建", c.token, grandchild.id);
  console.log("PASS A02 父级授权修改与撤回不影响既有子级配置", c.id);
}

async function moveConflicts(page, c) {
  const source = await folder(c, "移动前目录");
  const target = await folder(c, "移动到目录");
  const entries = ["同名甲.txt", "同名乙.txt", "无冲突.txt"];
  const originals = [];
  const incoming = [];
  for (const name of entries) incoming.push(await sendFile(c, name, "源=" + name, { folderId: source.id }));
  for (const name of entries.slice(0, 2)) originals.push(await sendFile(c, name, "目标=" + name, { folderId: target.id }));
  const before = await files(c, source.id);
  const first = before.items.find(entry => entry.file.id === incoming[0].id);
  await patch(c.drive + "/entries/" + first.id, c.token, { name: entries[1] }, 409);
  const region = driveRegion(page);
  await browse(page, c);
  await enterFolder(region, source.name);
  for (const name of entries) await region.getByRole("checkbox", { name: "选择 " + name, exact: true }).check();
  const move = async rule => {
    await button(region, "移动到").click();
    const dialog = page.getByRole("dialog", { name: "移动到" });
    await button(dialog, "展开 全部文件").click();
    await button(dialog, target.name).click();
    await dialog.getByLabel("遇到同名项目").selectOption(rule);
    await button(dialog, "移动到此处").click();
    await expect(dialog).toHaveCount(0);
  };
  await move("SKIP");
  await visible(region.getByRole("status").filter({ hasText: "目标目录已有同名项，已跳过" }));
  assert.deepEqual((await files(c, source.id)).items.map(entry => entry.name).sort(), entries.slice(0, 2).sort());
  assert.equal((await files(c, target.id)).total, 3);
  await screenshot(page, "move-skip");
  await move("AUTO_RENAME");
  await visible(region.getByText("当前没有文件", { exact: true }));
  const after = await files(c, target.id);
  assert.equal(after.total, 5);
  assert.equal(new Set(after.items.map(entry => entry.name)).size, 5);
  for (const file of originals) assert.equal(await serveBody(c.token, filePath(file) + "/download"), "目标=" + file.name);
  for (const file of incoming) assert.equal(await serveBody(c.token, filePath(file) + "/download"), "源=" + file.name);
  console.log("PASS A05 同目录改名冲突，H5批量跳过与自动改名保留所有字节", c.id);
}

async function mixedDeletion(page, c, _actors, other) {
  const tree = await folder(c, "含待审的删除目录");
  const child = await folder(c, "删除子目录", c.token, tree.id);
  const item = await sendFile(c, "将删除的公开项.txt", "counted", { folderId: child.id });
  const retained = await sendFile(c, "目录外保留.txt", "keep");
  const ticket = await api(filePath(item) + "/access", { token: c.token });
  await setCloudModeration(c, "MANUAL");
  const pending = await sendFile(c, "将删除的待审项.txt", "awaiting", { folderId: tree.id });
  assert.equal(pending.reviewStatus, "PENDING");
  await patch(c.drive + "/entries/" + tree.id, c.token, { parentId: child.id }, 409);
  await patch(c.drive + "/entries/" + tree.id, c.token, { parentId: other.folderId }, 404);
  await drop(c.drive + "/folders/" + c.folderId, c.token, 409, { revision: "root" });
  const deletion = c.drive + "/folders/" + tree.id;
  const preview = () => api(deletion + "/deletion-preview", { token: c.token });
  const initial = await preview();
  assert.deepEqual([initial.folders, initial.files, initial.pending, initial.releasedBytes], [1, 2, 1, item.size]);
  const quota = async () => (await files(c)).quota.usedBytes;
  const occupied = await quota();
  const openPrompt = async () => {
    await button(driveRegion(page), "更多 " + tree.name).click();
    await button(page.getByRole("dialog"), "删除 " + tree.name).click();
    await page.getByText("继续", { exact: true }).click();
    await visible(page.getByText(/下级目录1个，文件[23]个，其中待审[12]个/));
  };
  await browse(page, c);
  await openPrompt();
  await page.getByText("取消", { exact: true }).click();
  await visible(button(driveRegion(page), tree.name));
  assert.deepEqual(await preview(), initial);
  assert.equal(await quota(), occupied);
  const added = await sendFile(c, "确认后新到的待审项.txt", "late", { folderId: child.id });
  assert.equal(added.reviewStatus, "PENDING");
  await drop(deletion, c.token, 409, { revision: initial.revision });
  await openPrompt();
  await visible(page.getByText(/文件3个，其中待审2个/));
  await screenshot(page, "mixed-tree-deletion");
  const removed = page.waitForResponse(response => response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1" + deletion);
  await page.getByText("永久删除", { exact: true }).click();
  assert.equal((await removed).status(), 200);
  assert.equal(await quota(), retained.size);
  await api(c.drive + "?folderId=" + child.id, { token: c.token, status: 404 });
  await api(filePath(pending), { token: c.token, status: 404 });
  await review(c, pending, "PASS", "删除后迟到审批", 409);
  assert.equal((await fetch(new URL(ticket.url, origin))).status, 404);
  assert.equal(await quota(), occupied - item.size);
  console.log("PASS A06 非法移动、根目录保护、取消、过期修订与公开待审混合树删除", c.id);
}

async function identityMatrix(browser, c, actors) {
  const { owner, member, outsider, admin } = actors;
  await joinMember(c, member, true);
  const media = await readFile(resolve(__dirname, "../fixtures/sample-image.png"));
  const published = await sendFile(c, "成员限定.png", media, { type: "image/png" });
  await setCloudModeration(c, "MANUAL");
  const entry = await post('/posts', c.token, { communityId:c.id, sectionId:c.sectionId, title:'受限入口', body:'成员帖子' });
  const withPage = async (username, label) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(uiTimeout);
    try {
      if (username) await signIn(page, username);
      const requested = [];
      page.on("request", request => {
        if (new URL(request.url()).pathname.startsWith("/api/v1" + c.drive)) requested.push(request.url());
      });
      await browse(page, c);
      await visible(page.getByRole("heading", { name: "你还没有加入社区", exact: true }));
      await visible(button(page, label));
      await expect(driveRegion(page)).toHaveCount(0);
      if (username) {
        await loc(page, "publish", { communityId: c.id, sectionId: c.sectionId });
        await expect(page.locator(".publish-permission, .publish-editor .page-state").first()).toBeVisible();
        const cloudTools = button(page, "云盘文件");
        if (await cloudTools.count()) await expect(cloudTools).toBeDisabled();
        await expect(button(page, "从社区云盘选择")).toHaveCount(0);
      }
      await loc(page, 'post-detail', { id:entry.id, comments:1 });
      await visible(page.getByRole('heading',{name:'你还没有加入社区'}));
      await expect(button(page,'从社区云盘选择')).toHaveCount(0);
      await loc(page, 'channels', { communityId:c.id });
      await visible(page.locator('.auth-submit, [role=alert], .community-join').first());
      await expect(button(page,'从社区云盘选择')).toHaveCount(0);
      await expect(button(page,'云盘文件')).toHaveCount(0);
      assert.deepEqual(requested, []);
    } finally { await page.close(); }
  };
  const blocked = async (token, directoryStatus) => {
    for (const query of ["", "?view=SEARCH&keyword=成员限定", "?view=MINE", "?fileId=" + published.id]) {
      await api(c.drive + query, { token, status: directoryStatus });
    }
    if (token) await api(filePath(published) + "/access", { token, status: 404 });
    await serveBody(token, filePath(published) + "/download", 404);
  };
  await blocked(undefined, 401);
  await blocked(outsider.token, 403);
  await blocked(admin.token, 403);
  await withPage(null, "登录后加入");
  await withPage("newbie", "申请加入");
  const pendingRequest = await post(c.root + "/join", outsider.token, {});
  assert.equal(pendingRequest.joinRequest.status, "PENDING");
  await blocked(outsider.token, 403);
  await withPage("newbie", "审核中");
  await withPage("admin", "申请加入");
  const administrative = await api(filePath(published) + "/access?manage=1", { token: admin.token });
  const response = await fetch(new URL(administrative.url, origin));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), media);
  await post(c.root + "/join-requests/" + pendingRequest.joinRequest.id + "/review", c.token, { status: "APPROVED" });
  const pending = await sendFile(c, "本人待审可见.txt", "pending", { token: member.token });
  const rejected = await sendFile(c, "本人驳回可见.txt", "reject", { token: member.token });
  for (const token of [owner.token, member.token]) {
    assert.ok((await files(c, c.folderId, token)).items.some(entry => entry.file?.id === pending.id));
    await serveBody(token, filePath(pending) + "/download", 404);
  }
  assert.ok(!(await files(c, c.folderId, outsider.token)).items.some(entry => entry.file?.id === pending.id));
  await api(filePath(pending), { token: outsider.token, status: 404 });
  await review(c, rejected, "HIDE", "隔离验收驳回原因");
  const personal = await api(c.drive + "?view=MINE&reviewStatus=HIDDEN", { token: member.token });
  assert.deepEqual(personal.items.map(entry => [entry.file.id, entry.file.error]), [[rejected.id, "隔离验收驳回原因"]]);
  await drop(filePath(pending), member.token, 200);
  await api(filePath(pending), { token: member.token, status: 404 });
  const ticket = await api(filePath(published) + "/access", { token: outsider.token });
  await post(c.root + "/leave", outsider.token, {});
  await blocked(outsider.token, 403);
  await withPage("newbie", "申请加入");
  assert.equal((await fetch(new URL(ticket.url, origin))).status, 404);
  const group = await post(c.root+'/channel-groups',c.token,{name:'引用用量'});
  const room = await post(c.root+'/channels',c.token,{groupId:group.id,name:'绑定核对',kind:'TEXT'});
  const messages=c.root+'/channels/'+room.id+'/messages';
  const reply=await post('/posts/'+entry.id+'/comments',c.token,{body:'引用核对'});
  const msg=await post(messages,c.token,{body:'引用核对'});
  const used = async ()=>(await files(c)).quota.usedBytes;
  const initial = await used();
  assert.equal(initial,published.size);
  for(const fileIds of [[published.id],[],[published.id],[]]) {
    for(const path of ['/posts/'+entry.id,'/comments/'+reply.id,messages+'/'+msg.id]) {
      const updated=await patch(path,c.token,{body:'引用核对',fileIds});
      assert.deepEqual(updated.attachments.map(a=>a.id),fileIds);
      assert.equal(await used(),initial);
    }
  }
  console.log('PASS A11 帖子、评论和频道两次绑定、解绑，12次复查余额不变',initial);
  console.log("PASS A10 多身份浏览准入、管理预览、待审归属、驳回原因和上传者撤回", c.id);
}

async function mixedUpload(page, c) {
  const source = resolve(__dirname, "../fixtures/sample-video.webm");
  const bytes = await readFile(source);
  const names = Array.from({ length: 4 }, (_, index) => "拖放媒体-" + (index + 1) + ".webm");
  const nativeDirectory = join(evidence, "拖放目录");
  await mkdir(nativeDirectory, { recursive: true });
  await writeFile(join(nativeDirectory, "不应上传.txt"), "ignored directory child");
  await Promise.all(names.map(name => writeFile(join(evidence, name), bytes)));
  const polls = marker();
  const posted = [];
  const routePoll = url => /^\/api\/v1\/files\/[0-9a-f-]{36}$/.test(url.pathname);
  const pollRequests = new Set();
  const holdPoll = async route => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    if (posted.some(file => file.id === id)) {
      pollRequests.add(id);
      await polls.promise;
    }
    await route.continue();
  };
  await page.route(routePoll, holdPoll);
  page.on("response", async response => {
    if (response.request().method() === "POST" && new URL(response.url()).pathname === "/api/v1/files" && response.status() === 201) {
      const { data, requestId } = await response.json();
      posted.push(data);
      console.log("POST /files H5", response.status(), data.id, data.status, requestId);
    }
  });
  const region = driveRegion(page);
  const tasks = page.getByRole("complementary", { name: "上传任务", exact: true });
  await browse(page, c);
  await visible(button(region, "上传"));
  const center = await region.locator(".drive-file-area").boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const drag = { x: center.x + center.width / 2, y: center.y + center.height / 2,
    data: { items: [], files: [...names.map(name => join(evidence, name)), nativeDirectory], dragOperationsMask: 1 } };
  try {
    for (const type of ["dragEnter", "dragOver", "drop"]) await cdp.send("Input.dispatchDragEvent", { ...drag, type });
    await visible(region.getByText("暂不支持上传文件夹", { exact: true }));
    await expect.poll(() => pollRequests.size, { timeout }).toBe(3);
    assert.equal(posted.length, 3);
    assert.ok(posted.every(file => file.status === "PROCESSING"));
    await expect(tasks.getByText(/处理中/)).toHaveCount(3);
    await expect(tasks.getByText(/等待上传/)).toHaveCount(1);
    await expect(tasks.getByRole("listitem")).toHaveCount(4);
    await screenshot(page, "mixed-drop-three-active");
    polls.resolve();
    await expect(tasks.getByText(/上传成功/)).toHaveCount(4, { timeout: 45_000 });
    const uploaded = (await files(c)).items.map(item => [item.name, item.file?.status, item.file?.mimeType]);
    assert.deepEqual(uploaded, names.map(name => [name, "READY", "video/mp4"]));
    console.log("PASS A07 真实目录与文件混合拖放，三项处理中第四项等待", c.id);
  } finally {
    polls.resolve();
    await page.unrouteAll({ behavior: "wait" });
    await cdp.detach();
  }
}

async function driveViews(page, c, actors) {
  await joinMember(c, actors.member);
  const manual = await folder(c, "文稿目录");
  const imageFolder = await folder(c, "图片目录");
  const a = await sendFile(c, "文档-A.txt", "1234", { folderId: manual.id });
  const b = await sendFile(c, "文档-B.txt", "12", { folderId: imageFolder.id, token: actors.member.token });
  const png = await readFile(resolve(__dirname, "../fixtures/sample-image.png"));
  const photo = await sendFile(c, "照片.png", png, { type: "image/png", folderId: imageFolder.id });
  const region = driveRegion(page);
  const names = () => region.locator(".drive-row__name").evaluateAll(rows => rows.map(row => row.getAttribute("aria-label")));
  await browse(page, c);
  await enterFolder(region, manual.name);
  await visible(button(region, a.name));
  await button(region, "网格").click();
  await visible(region.locator(".drive-grid"));
  await button(region, "列表").click();
  await visible(region.locator(".drive-rows"));
  const query = region.getByRole("textbox", { name: "搜索云盘文件" });
  await query.fill("文档");
  await query.press("Enter");
  await expect.poll(names).toEqual([a.name, b.name]);
  await visible(region.getByText("全部文件 / 图片目录", { exact: true }));
  await region.getByLabel("排序方式").selectOption("SIZE");
  await expect.poll(names).toEqual([b.name, a.name]);
  await button(region, "切换排序方向").click();
  await expect.poll(names).toEqual([a.name, b.name]);
  await screenshot(page, "drive-search-and-size-order");
  const requestPage = pageNumber => api(c.drive + "?view=SEARCH&keyword=文档&sortBy=SIZE&order=desc&pageSize=1&page=" + pageNumber, { token: c.token });
  const page1 = await requestPage(1);
  const page2 = await requestPage(2);
  assert.deepEqual([page1.total, page1.items[0].file.id, page2.items[0].file.id, (await requestPage(1)).items[0].file.id], [2, a.id, b.id, a.id]);
  const pagedSearch = url => url.pathname === "/api/v1" + c.drive && url.searchParams.get("keyword") === "文档-";
  const onePerPage = route => {
    const url = new URL(route.request().url());
    url.searchParams.set("pageSize", "1");
    return route.continue({ url: url.href });
  };
  await page.route(pagedSearch, onePerPage);
  await query.fill("文档-");
  await query.press("Enter");
  await expect.poll(names).toEqual([a.name]);
  await button(region, "下一页").click();
  await expect.poll(names).toEqual([b.name]);
  await button(region, "上一页").click();
  await expect.poll(names).toEqual([a.name]);
  await button(region, "下一页").click();
  await expect.poll(names).toEqual([b.name]);
  await page.unroute(pagedSearch, onePerPage);
  await button(region, "更多 " + b.name).click();
  await button(page.getByRole("dialog"), "打开所在目录").click();
  await visible(region.getByRole("navigation", { name: "当前路径" }).getByRole("button", { name: imageFolder.name }));
  await expect.poll(async () => new Set(await names())).toEqual(new Set([b.name, photo.name]));
  const sidebar = page.getByRole("complementary", { name: "目录与容量" });
  await button(sidebar, "图片").click();
  await expect.poll(names).toEqual([photo.name]);
  await button(region, photo.name).dblclick();
  const preview = page.getByRole("dialog", { name: "图片预览", exact: true });
  const image = preview.getByRole("img", { name: photo.name, exact: true });
  await expect.poll(() => image.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  const rectangle = await image.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(Math.abs(rectangle.x + rectangle.width / 2 - viewport.width / 2) <= 2, "horizontal preview position");
  assert.ok(Math.abs(rectangle.y + rectangle.height / 2 - viewport.height / 2) <= 2, "vertical preview position");
  await screenshot(page, "drive-image-preview-centered");
  await button(preview, "关闭大图").click();
  await expect(preview).toHaveCount(0);
  await button(sidebar, "文档").click();
  await expect.poll(names).toEqual([a.name, b.name]);
  await button(region, b.name).dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(region, "更多 " + b.name).click();
  const menu = page.getByRole("dialog", { name: b.name });
  await visible(button(menu, "下载 " + b.name));
  await button(menu, "关闭").click();
  await button(sidebar, "我的上传").click();
  await expect.poll(async () => new Set(await names())).toEqual(new Set([a.name, photo.name]));
  console.log("PASS A14 H5列表网格、跨目录搜索、所在路径、分类、我的上传和真实分页排序", c.id);
}

async function switchDuringSearch(page, c, file, switchView) {
  const captured = marker();
  const release = marker();
  const completion = marker();
  const oldRequest = url => url.pathname === "/api/v1" + c.drive && url.searchParams.get("view") === "SEARCH";
  await page.route(oldRequest, async route => {
    try {
      const response = await route.fetch();
      const { data } = await response.json();
      assert.ok(data.items.some(entry => entry.file?.id === file.id));
      captured.resolve();
      await release.promise;
      try { await route.fulfill({ response }); }
      catch (error) { if (!/already handled|interception|aborted/i.test(error.message)) throw error; }
      completion.resolve();
    } catch (error) { captured.reject(error); completion.resolve(error); }
  }, { times: 1 });
  try {
    const search = driveRegion(page).getByRole("textbox", { name: "搜索云盘文件" });
    await search.fill(file.name);
    await search.press("Enter");
    await Promise.race([captured.promise, delay(uiTimeout).then(() => assert.fail("未截获旧社区搜索请求"))]);
    await switchView();
    release.resolve();
    assert.equal(await completion.promise, undefined);
    await page.evaluate(() => new Promise(resolveFrame => requestAnimationFrame(() => requestAnimationFrame(resolveFrame))));
  } finally { release.resolve(); await page.unrouteAll({ behavior: "wait" }); }
}

async function touchAndLateResponse(page, c, _actors, other) {
  const file = await sendFile(c, "触屏长按.txt", "private source");
  await folder(other, "切换后新社区目录");
  const region = driveRegion(page);
  await browse(page, c);
  const row = button(region, file.name);
  await visible(row);
  const bounds = await row.boundingBox();
  assert.ok(bounds);
  const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
  await visible(region.getByText("已选1项", { exact: true }));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(region.getByRole("checkbox", { name: "选择 " + file.name })).toBeChecked();
  await screenshot(page, "touch-long-press-selection");
  await cdp.detach();

  await switchDuringSearch(page, c, file, async () => {
    await browse(page, other);
    await visible(button(region, "切换后新社区目录"));
  });
  await expect(region.getByRole("textbox", { name: "搜索云盘文件" })).toHaveValue("");
  await expect(button(region, file.name)).toHaveCount(0);
  await expect(region.getByText("已选1项", { exact: true })).toHaveCount(0);
  await visible(button(region, "切换后新社区目录"));
  await screenshot(page, "after-late-previous-community-response");

  await browse(page, c);
  await visible(row);
  await switchDuringSearch(page, c, file, async () => {
    await loc(page, "profile");
    const logout = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/auth/logout");
    await button(page, "退出登录").click();
    assert.ok((await logout).ok());
    await browse(page, c);
    await visible(button(page, "登录后加入"));
    await signIn(page, "newbie");
    await browse(page, c);
    await visible(button(page, "加入社区"));
  });
  await expect(region).toHaveCount(0);
  await expect(page.getByText(file.name, { exact: true })).toHaveCount(0);
  await screenshot(page, "after-late-previous-account-response");
  console.log("PASS A15 375px触屏长按和跨社区、跨账号迟到响应隔离", c.id, other.id);
}

async function additionalChecks(actors) {
  const browser = await chromium.launch();
  const only = process.env.DRIVE_EXTRA_CASE;
  const errors = [];
  const cases = [["policy", independentPolicy], ["move", moveConflicts], ["deletion", mixedDeletion],
    ["identity", identityMatrix], ["upload", mixedUpload], ["views", driveViews], ["touch", touchAndLateResponse]];
  if (only) assert.ok(cases.some(([label]) => label === only), only);
  try {
    console.log("Chromium", browser.version());
    for (const [label, run] of cases) {
      if (only && only !== label) continue;
      let page;
      try {
        if (label === "policy") { await run(actors); continue; }
        const c = await community(actors, label, label === "identity");
        await setCloudModeration(c, "PASS");
        if (label === "identity") { await run(browser, c, actors); continue; }
        const other = ["deletion", "touch"].includes(label) ? await community(actors, label + "-other") : null;
        const width = label === "touch" ? 375 : 1440;
        page = await browser.newPage({ viewport: { width, height: 900 }, hasTouch: label === "touch", isMobile: label === "touch" });
        page.setDefaultTimeout(uiTimeout);
        await signIn(page, "momo");
        await run(page, c, actors, other);
      } catch (error) { console.error("FAIL", label, error); errors.push(label); }
      finally { await page?.close(); }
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
  if (only === "extra") await additionalChecks(actors);
}

module.exports = { api, login, community, joinMember, files, fillQuota, sendFile, signIn, browse, put, post, patch, maxBytes };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
