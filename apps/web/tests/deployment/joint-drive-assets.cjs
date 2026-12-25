const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { mkdir, readFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { chromium, expect } = require("@playwright/test");
const { classicDecoration } = require("@perfectly/contracts/decoration-policy");

const base = new URL(process.env.PERFECTLY_LIVE_BASE ?? "http://127.0.0.1:10193");
const evidence = resolve(process.env.JOINT_DRIVE_ASSET_EVIDENCE ?? ".local/joint-drive-assets");
const timeout = 15_000;
const caption = "联动封面图";
const fixture = "联动频道媒体附件";
const fieldKey = "asset_coins";

async function api(path, { token, method = "GET", data, status = method === "POST" ? 201 : 200 } = {}) {
  const form = data instanceof FormData;
  const response = await fetch(new URL("/api/v1" + path, base), {
    method,
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data !== undefined && !form ? { "Content-Type": "application/json" } : {}),
    },
    body: form ? data : JSON.stringify(data),
    signal: AbortSignal.timeout(timeout),
  });
  const body = await response.json();
  const context = method + " " + path + " " + response.status + " " + body.message + " #" + body.requestId;
  console.log(context);
  assert.equal(response.status, status, context);
  assert.equal(body.code, status >= 400 ? status : 0, context);
  return status < 400 ? body.data : body;
}

function login(username) {
  return api("/auth/login", { method: "POST", data: { username, password: "demo12345" } });
}

function route(page, name, params = {}) {
  return page.goto(new URL("/#/pages/" + name + "/index?" + new URLSearchParams(params), base).href);
}

async function signIn(page, username) {
  page.setDefaultTimeout(timeout);
  await route(page, "login");
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ }).first()).toBeVisible();
}

async function capture(page, name) {
  const width = page.viewportSize().width;
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflow <= 1, name + " horizontal overflow " + overflow);
  await page.screenshot({ path: join(evidence, name + "-" + width + ".png"), animations: "disabled" });
}

async function upload(root, owner, folder, name, mime, source) {
  const form = new FormData();
  const bytes = await readFile(resolve(__dirname, "../fixtures", source));
  form.set("file", new Blob([bytes], { type: mime }), name);
  form.set("communityId", root.split("/").at(-1));
  form.set("purpose", "CLOUD");
  form.set("folderId", folder.id);
  const accepted = await api("/files", { token: owner, method: "POST", data: form });
  await expect.poll(async () => (await api("/files/" + accepted.id, { token: owner })).status, { timeout }).toBe("READY");
  return { ...await api("/files/" + accepted.id, { token: owner }), bytes };
}

function review(file, verdict, token) {
  return api("/moderation/" + file.moderationId + "/review", {
    token, method: "POST", data: { targetType: "FILE", verdict, reason: "真实装修素材验收" },
  });
}

function revision(state) {
  return { expectedRevision: state.revision, baseVersionId: state.currentVersionId };
}

function release(state, summary) {
  return { ...revision(state), operationId: randomUUID(), changeSummary: summary };
}

const fileId = ref => ref?.fileId;
const coverAsset = view => view.page.blocks.cover.props?.asset;

function assetsDocument(image, video) {
  const doc = classicDecoration();
  const home = doc.pages[0];
  home.blocks.cover.props = { ...home.blocks.cover.props, asset: { fileId: image.id, kind: "IMAGE", alt: caption }, height: 220 };
  doc.background.media = { fileId: video.id, kind: "VIDEO" };
  doc.background.poster = { fileId: image.id, kind: "IMAGE" };
  return doc;
}

async function fileBytes(path, status, extra = {}) {
  const response = await fetch(new URL(path, base), { ...extra, signal: AbortSignal.timeout(timeout) });
  assert.equal(response.status, status, new URL(path, base).pathname);
  return Buffer.from(await response.arrayBuffer());
}

const memberAccess = (file, token) => api("/files/" + file.id + "/access", { token });
const managerAccess = (file, token) => api("/files/" + file.id + "/access?manage=1", { token });
const authHeader = token => ({ Authorization: "Bearer " + token });

function references(attachments, files, available) {
  assert.deepEqual(attachments.map(file => file.id), files.map(file => file.id));
  for (const attachment of attachments) {
    assert.equal(attachment.available, available, attachment.id);
    if (!available) assert.equal(attachment.url, null, attachment.id);
  }
}

async function fixtureCommunity() {
  const [manager, member, platform, newcomer] = await Promise.all(["momo", "demo", "admin", "newbie"].map(login));
  const suffix = Date.now().toString(36);
  const community = await api("/communities", { method: "POST", token: platform.token, data: {
    slug: "joint-drive-assets-" + suffix, name: "云盘素材验收 " + suffix,
    description: "覆盖真实图片、视频及共享文件引用", ownerId: manager.user.id, joinApprovalRequired: false,
  } });
  const cid = community.id;
  const root = "/communities/" + cid;
  const drive = root + "/drive";
  const deco = root + "/decoration";
  const token = manager.token;
  await api(root + "/join", { token: member.token, method: "POST", data: {} });
  for (const actor of [platform,newcomer]) assert.notEqual((await api(root + "/me", { token: actor.token })).membership?.status, "APPROVED");
  await api(root + "/announcements", { token, method: "POST", data: { text: "预览公告可读", clientRequestId: randomUUID().replaceAll("-", "") } });
  const list = await api(drive, { token });
  const source = await api(drive + "/folders", { token, method: "POST", data: { name: "原始素材", parentId: list.path[0].id } });
  const archive = await api(drive + "/folders", { token, method: "POST", data: { name: "联动归档", parentId: list.path[0].id } });
  await api(root + "/moderation?scope=CLOUD", { token, method: "PUT", data: { mode: "MANUAL" } });
  const image = await upload(root, token, source, "联动封面.png", "image/png", "sample-image.png");
  const video = await upload(root, token, source, "联动视频.webm", "video/webm", "sample-video.webm");
  const spare = await upload(root, token, source, "权限对照.png", "image/png", "sample-image.png");
  assert.equal(image.kind, "IMAGE");
  assert.equal(video.kind, "VIDEO");
  assert.equal(video.mimeType, "video/mp4");
  for (const file of [image, video, spare]) assert.equal(file.reviewStatus, "PENDING");
  assert.equal((await api(drive, { token })).quota.usedBytes, 0);

  const doc = assetsDocument(image, video);
  const initial = await api(deco + "/draft", { token });
  const pending = await api(deco + "/draft", { token, method: "PUT", status: 400, data: { ...revision(initial), document: doc } });
  assert.ok(pending.issues.some(issue => issue.code === "UNAVAILABLE" && issue.path === "document.background.media.fileId"));
  for (const file of [image, video, spare]) await review(file, "PASS", token);
  const beforePublish = await api(deco + "/preview", { token: platform.token, method: "POST", data: { document: doc, perspective: "member" } });
  assert.equal(fileId(coverAsset(beforePublish.view)), image.id);
  assert.equal(fileId(beforePublish.view.background.media), video.id);
  const draft = await api(deco + "/draft", { token, method: "PUT", data: { ...revision(initial), document: doc } });
  assert.equal((await api(deco, { token: member.token })).versionId, initial.currentVersionId);
  const first = await api(deco + "/publish", { token, method: "POST", data: release(draft, "启用云盘图片与视频") });
  const currentDocument = structuredClone(doc);
  currentDocument.pages[0].name = "素材联动首页";
  const secondDraft = await api(deco + "/draft", { token, method: "PUT", data: { ...revision(first), document: currentDocument } });
  const published = await api(deco + "/publish", { token, method: "POST", data: release(secondDraft, "调整首页名称") });
  assert.notEqual(published.currentVersionId, first.currentVersionId);
  assert.equal(fileId(coverAsset(await api(deco, { token: member.token }))), image.id);

  const { sections } = await api(root, { token });
  const post = await api("/posts", { token, method: "POST", data: { communityId: cid, sectionId: sections[0].id,
    title: "云盘引用联动", body: "联动正文只对已加入成员开放", fileIds: [image.id, video.id] } });
  assert.equal(post.status, "PUBLISHED");
  const comment = await api("/posts/" + post.id + "/comments", { token, method: "POST", data: {
    body: "云盘联动评论", fileIds: [image.id, video.id],
  } });
  assert.equal(comment.status, "PUBLISHED");
  const group = await api(root + "/channel-groups", { token, method: "POST", data: { name: "素材联动" } });
  const createChannel = (name, kind) => api(root + "/channels", { token, method: "POST", data: { groupId: group.id, name, kind, memberOnly: true } });
  const channel = await createChannel("素材文字频道", "TEXT");
  const voice = await createChannel("素材语音频道", "VOICE");
  const channelPath = root + "/channels/" + channel.id;
  const message = await api(channelPath + "/messages", { token, method: "POST", data: {
    clientRequestId: randomUUID(), body: fixture, fileIds: [image.id, video.id],
  } });
  references(post.attachments, [image,video], true);
  references(comment.attachments, [image,video], true);
  references(message.attachments, [image,video], true);
  console.log("PASS 待审素材拒绝绑定，图片视频获批预览、发布与三处引用");
  return { manager, member, platform, newcomer, cid, root, drive, deco, token, source, archive, image, video, spare,
    doc, published, historicalId: first.currentVersionId, post, comment, channel, voice, channelPath, message };
}

async function assertAccess(f) {
  const { root, deco, member, platform, newcomer, token, image, video, post } = f;
  for (const file of [image, video]) {
    const forMember = await memberAccess(file, member.token);
    const forManager = await managerAccess(file, platform.token);
    assert.notEqual(forMember.url, forManager.url);
    const memberBytes = await fileBytes(forMember.url, 200);
    const manageBytes = await fileBytes(forManager.url, 200);
    assert.deepEqual(memberBytes, manageBytes);
    if (file.kind === "IMAGE") assert.deepEqual(memberBytes, file.bytes);
    else {
      const ranged = await fileBytes(forMember.url, 206, { headers: { Range: "bytes=0-31" } });
      assert.deepEqual(ranged, memberBytes.subarray(0, 32));
      assert.equal(memberBytes.toString("ascii", 4, 8), "ftyp");
    }
    await fileBytes(forManager.url + "&download=1", 403);
    await api("/files/" + file.id + "/access?manage=1", { token: member.token, status: 403 });
    for (const actor of [newcomer, platform]) {
      await api("/files/" + file.id + "/access", { token: actor.token, status: 404 });
      await fileBytes("/api/v1/files/" + file.id + "/content", 404, { headers: authHeader(actor.token) });
      await fileBytes("/api/v1/files/" + file.id + "/download", 404, { headers: authHeader(actor.token) });
    }
    await fileBytes("/api/v1/files/" + file.id + "/content", 404);
  }
  const field = await api(root + "/custom-fields", { token, method: "POST", data: {
    key: fieldKey, name: "素材验收金币", kind: "NUMBER", defaultValue: 0, public: true, hookEditable: true,
  } });
  assert.equal(field.defaultValue, 0);
  const hook = await api(root + "/hooks", { token, method: "POST", data: {
    name: "验收阅读奖励", event: "AFTER_POST_VIEW", script: "user.fields.asset_coins += 5;",
  } });
  await api("/hooks/" + hook.id, { token, method: "PATCH", data: { version: hook.version, enabled: true } });
  for (const actor of [newcomer, platform]) {
    const denied = await api("/posts/" + post.id + "?visitId=" + randomUUID(), { token: actor.token, status: 403 });
    assert.equal(denied.communityAccessRequired.communityId, f.cid);
    const blocked = await api(f.drive, { token: actor.token, status: 403 });
    assert.equal(blocked.communityAccessRequired.communityId, f.cid);
    await api(deco, { token: actor.token, status: 403 });
  }
  await api(deco + "/preview", { token: platform.token, method: "POST", status: 403, data: {
    document: f.doc, perspective: "member", postId: post.id,
  } });
  const preview = await api(deco + "/preview", { token, method: "POST", data: {
    document: f.doc, perspective: "member", postId: post.id,
  } });
  assert.equal(preview.post.id, post.id);
  const logs = () => api("/hooks/" + hook.id + "/runs", { token });
  assert.equal((await logs()).total, 0);
  await api("/posts/" + post.id + "?visitId=" + randomUUID(), { token: member.token });
  await expect.poll(async () => (await logs()).total).toBe(1);
  const profile = await api(root + "/profiles/" + member.user.id + "/fields", { token: member.token });
  assert.equal(profile.fields.find(item => item.key === fieldKey).value, 5);
  console.log("PASS L07 非成员直达拦截、独立管理地址、预览无阅读奖励及成员对照");
}

async function memberPageEvidence(browser, f, issues) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  await signIn(page, "demo");
  for (const width of [375, 768, 1440]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 950 });
    await route(page, "feed", { communityId: f.cid });
    const picture = page.locator(".dc-cover img.dc-picture").first();
    await expect(picture).toBeVisible();
    await expect(picture).toHaveJSProperty("complete", true);
    await expect.poll(() => picture.evaluate(element => element.naturalWidth)).toBeGreaterThan(0);
    await capture(page, "published-cover");
  }
  const video = page.locator(".dc-scene video").first();
  await expect.poll(() => video.evaluate(element => element.currentTime)).toBeGreaterThan(0);
  const expired = "**/files/" + f.video.id + "/content?ticket=*";
  let issued = 0;
  const trackIssue = response => {
    if (new URL(response.url()).pathname === "/api/v1/files/" + f.video.id + "/access" && response.ok()) issued += 1;
  };
  page.on("response", trackIssue);
  await page.route(expired, route => route.fulfill({ status: 404, contentType: "application/json", body: '{"message":"地址已过期"}' }));
  await page.reload();
  await expect(page.locator(".dc-scene .dc-back img").first()).toBeVisible();
  await expect(page.locator(".dc-scene video")).toHaveCount(0);
  try {
    await expect.poll(() => issued, { timeout: 2_000 }).toBe(2);
  } catch {
    issues.push("A18 素材地址失效后的取址次数应为2，实测" + issued);
  } finally {
    page.off("response", trackIssue);
  }
  await capture(page, "expired-video-poster");
  await page.unroute(expired);
  await page.reload();
  await expect(page.locator(".dc-scene video").first()).toBeVisible();
  const oldUrl = await page.locator(".dc-cover img.dc-picture").first().getAttribute("src");
  assert.ok(oldUrl?.includes("/content?ticket="));
  await route(page, "post-detail", { id: f.post.id, comments: 1 });
  await expect(page.getByText("联动正文只对已加入成员开放", { exact: true })).toBeVisible();
  await expect(page.getByText("云盘联动评论", { exact: true })).toBeVisible();
  await capture(page, "post-and-comment-before");
  await route(page, "profile");
  const logout = page.waitForResponse(response => new URL(response.url()).pathname === "/api/v1/auth/logout");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  assert.ok((await logout).ok());
  await route(page, "feed", { communityId: f.cid });
  await expect(page.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await signIn(page, "newbie");
  await route(page, "feed", { communityId: f.cid });
  await expect(page.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await expect(page.locator(".dc-cover img.dc-picture, .dc-scene video")).toHaveCount(0);
  await fileBytes(oldUrl, 404);
  await capture(page, "switched-account-no-assets");
  await page.close();
  console.log("PASS 三档实际发布，视频播放和过期海报，帖子评论读回，同标签页换号后旧地址和画面失效");
}

async function visitorEvidence(browser, f) {
  const guest = await browser.newPage({ viewport: { width: 375, height: 812 } });
  await route(guest, "post-detail", { id: f.post.id });
  await expect(guest.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await expect(guest.getByText("联动正文只对已加入成员开放")).toHaveCount(0);
  await capture(guest, "guest-post-gate");
  await route(guest, "community-files", { communityId: f.cid, fileId: f.image.id });
  await expect(guest.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await expect(guest.getByRole("region", { name: "云盘文件" })).toHaveCount(0);
  await capture(guest, "guest-drive-gate");
  await guest.close();

  const manager = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  await signIn(manager, "admin");
  const accesses = [];
  manager.on("response", response => {
    const url = new URL(response.url());
    if (url.pathname === "/api/v1/files/" + f.image.id + "/access") accesses.push([url.searchParams.get("manage"), response.status()]);
  });
  await route(manager, "community-admin", { communityId: f.cid, tab: "decoration" });
  const editor = manager.locator("dialog.dc-editor");
  await expect(editor).toBeVisible();
  await expect(editor.locator(".dc-cover img.dc-picture").first()).toBeVisible();
  await expect.poll(() => accesses.some(([manage,status]) => manage === "1" && status === 200)).toBe(true);
  assert.ok(accesses.every(([manage, status]) => manage === "1" || status === 403 || status === 404), JSON.stringify(accesses));
  console.log("未加入管理员在编辑器中的图片取址", JSON.stringify(accesses));
  await expect(editor.getByText("预览公告可读", { exact: true }).first()).toBeVisible();
  await capture(manager, "nonmember-management-preview");
  await manager.close();
  console.log("PASS L07 未登录直达和未加入的平台管理员管理预览");
}

async function openChannel(browser, f) {
  const context = await browser.newContext({ permissions: ["microphone"], viewport: { width: 1440, height: 950 } });
  await context.addInitScript(() => {
    const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const tracks = [];
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await capture(...args);
      tracks.push(...stream.getAudioTracks());
      return stream;
    };
    window.voiceCaptureStates = () => tracks.map(track => track.readyState);
  });
  const page = await context.newPage();
  await signIn(page, "demo");
  const updates = [];
  page.on("websocket", socket => socket.on("framereceived", ({ payload }) => {
    const event = JSON.parse(String(payload));
    if (event.type === "message.updated" && event.message.id === f.message.id) updates.push(event.message);
  }));
  await route(page, "channels", { communityId: f.cid });
  const roomList = page.getByRole("navigation", { name: "社区频道" });
  await roomList.getByRole("button", { name: f.voice.name, exact: true }).dblclick();
  await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.voiceCaptureStates())).toContain("live");
  await roomList.getByRole("button", { name: f.channel.name, exact: true }).click();
  await expect(page.getByText(/实时连接 · 在线/)).toBeVisible();
  const message = page.getByRole("article").filter({ hasText: fixture }).first();
  await expect(message).toBeVisible();
  await message.getByRole("button", { name: "播放视频 " + f.video.name, exact: true }).click();
  const preview = page.getByRole("dialog", { name: "视频预览" });
  await expect.poll(() => preview.locator("video").evaluate(element => element.currentTime)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.voiceCaptureStates())).toContain("live");
  await capture(page, "channel-video-while-voice");
  await preview.getByRole("button", { name: "关闭视频预览" }).click();
  await expect(preview).toHaveCount(0);
  await page.getByRole("button", { name: "退出语音" }).click();
  await expect.poll(() => page.evaluate(() => window.voiceCaptureStates())).toEqual(["ended"]);
  console.log("PASS A18 频道里语音采集与视频播放并行，关闭播放器和退出语音后各自停止");
  return { page, message, updates };
}

async function deleteFolderViaUi(browser, f) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  await signIn(page, "momo");
  await route(page, "community-files", { communityId: f.cid });
  await page.getByRole("button", { name: "更多 " + f.archive.name, exact: true }).click();
  await page.getByRole("button", { name: "删除 " + f.archive.name, exact: true }).click();
  await page.getByText("继续", { exact: true }).click();
  await expect(page.getByText(/文件2个/)).toBeVisible();
  await capture(page, "recursive-folder-confirmation");
  const removed = page.waitForResponse(response => response.request().method() === "DELETE" &&
    new URL(response.url()).pathname === "/api/v1" + f.drive + "/folders/" + f.archive.id);
  await page.getByText("永久删除", { exact: true }).click();
  assert.equal((await removed).status(), 200);
  await expect(page.getByRole("button", { name: f.archive.name, exact: true })).toHaveCount(0);
  await page.close();
}

async function verifyRemoval(browser, f, channel) {
  const files = [f.image,f.video];
  const usage = () => api(f.drive, { token: f.token }).then(list => list.quota.usedBytes);
  const list = await api(f.drive + "?folderId=" + f.source.id, { token: f.token });
  const originalBytes = await usage();
  assert.equal(originalBytes, files.reduce((sum, item) => sum + item.size, f.spare.size));
  const imageUrl = (await memberAccess(f.image, f.member.token)).url;
  for (const entry of list.items.filter(item => files.some(file => file.id === item.file?.id))) {
    const moved = await api(f.drive + "/entries/" + entry.id, { token: f.token, method: "PATCH", data: {
      parentId: f.archive.id, name: "改名-" + entry.name, onConflict: "AUTO_RENAME",
    } });
    assert.equal(moved.parentId, f.archive.id);
    assert.equal(moved.name, "改名-" + entry.name);
    assert.equal(moved.id, entry.id);
  }
  assert.equal(await usage(), originalBytes);
  assert.deepEqual(await fileBytes(imageUrl, 200), f.image.bytes);
  const movedView = await api(f.deco, { token: f.member.token });
  assert.equal(fileId(coverAsset(movedView)), f.image.id);
  references((await api("/posts/" + f.post.id, { token: f.member.token })).attachments, files, true);

  await review(f.video, "HIDE", f.token);
  const hiddenView = await api(f.deco, { token: f.member.token });
  assert.equal(fileId(hiddenView.background.media), undefined);
  assert.equal(fileId(hiddenView.background.poster), f.image.id);
  await api("/files/" + f.video.id + "/access?manage=1", { token: f.platform.token, status: 404 });
  assert.equal(await usage(), originalBytes - f.video.size);
  await review(f.video, "PASS", f.token);
  assert.equal(await usage(), originalBytes);
  assert.equal(fileId((await api(f.deco, { token: f.member.token })).background.media), f.video.id);
  await expect.poll(() => channel.updates.some(item => item.attachments?.[1]?.available === true)).toBe(true);
  channel.updates.length = 0;

  const impact = await api(f.drive + "/folders/" + f.archive.id + "/deletion-preview", { token: f.token });
  assert.equal(impact.files, 2);
  assert.equal(impact.releasedBytes, f.image.size + f.video.size);
  await deleteFolderViaUi(browser, f);
  await api(f.drive + "/folders/" + f.archive.id, { token: f.token, method: "DELETE", status: 404, data: { revision: impact.revision } });
  assert.equal(await usage(), f.spare.size);
  await fileBytes(imageUrl, 404);
  await expect.poll(() => channel.updates.some(item => item.attachments?.every(file => !file.available))).toBe(true);
  await expect(channel.message.getByText("附件不可用", { exact: false })).toHaveCount(2);
  references(channel.updates.at(-1).attachments, files, false);
  await capture(channel.page, "channel-assets-removed");
  references((await api("/posts/" + f.post.id, { token: f.member.token })).attachments, files, false);
  const comments = await api("/posts/" + f.post.id + "/comments", { token: f.member.token });
  references(comments.items.find(item => item.id === f.comment.id).attachments, files, false);
  const fallback = await api(f.deco, { token: f.member.token });
  assert.equal(fallback.background.fill, f.doc.background.fill);
  assert.deepEqual(fallback.background.colors, f.doc.background.colors);
  assert.equal(fileId(fallback.background.media), undefined);
  assert.equal(fileId(coverAsset(fallback)), undefined);
  const editorState = await api(f.deco + "/draft", { token: f.token });
  const historicalId = f.historicalId;
  const historical = await api(f.deco + "/versions/" + historicalId, { token: f.token });
  assert.deepEqual(historical.document, f.doc);
  const rejected = await api(f.deco + "/rollback", { token: f.token, method: "POST", status: 400,
    data: { ...release(editorState, "恢复已失效素材"), targetVersionId: historicalId } });
  const issues = rejected.issues.map(issue => issue.path);
  assert.ok(issues.includes("document.background.media.fileId"));
  assert.ok(issues.includes("document.pages.0.blocks.cover.props.asset.fileId"));
  const unchanged = await api(f.deco + "/draft", { token: f.token });
  assert.equal(unchanged.revision, editorState.revision);
  assert.equal(unchanged.currentVersionId, f.published.currentVersionId);
  console.log("PASS L06 UUID持久、改名移动、真实二次确认删目录、仅扣一次容量、频道实时失效及回滚指出素材路径");

  await route(channel.page, "feed", { communityId: f.cid });
  await expect(channel.page.locator(".dc-cover .community-hero__title").first()).toHaveText(/云盘素材验收/);
  await expect(channel.page.locator(".dc-cover .dc-picture")).toHaveCount(0);
  await expect(channel.page.locator(".dc-scene video")).toHaveCount(0);
  await capture(channel.page, "published-cover-fallback");
  await route(channel.page, "post-detail", { id: f.post.id, comments: 1 });
  await expect(channel.page.getByText("联动正文只对已加入成员开放", { exact: true })).toBeVisible();
  await expect(channel.page.getByText("云盘联动评论", { exact: true })).toBeVisible();
  await capture(channel.page, "post-and-comment-after");
}

async function revokedMembership(f, page) {
  const { member, token, root, drive, cid, spare } = f;
  const priorUrl = (await memberAccess(spare, member.token)).url;
  await fileBytes(priorUrl, 200);
  await api(root + "/members/" + member.user.id, { token, method: "DELETE" });
  await fileBytes(priorUrl, 404);
  await api(drive, { token: member.token, status: 403 });
  await api("/posts/" + f.post.id, { token: member.token, status: 403 });
  await fileBytes((await managerAccess(spare, token)).url, 200);
  await route(page, "community-files", { communityId: cid, fileId: spare.id });
  await expect(page.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await expect(page.getByRole("region", { name: "云盘文件" })).toHaveCount(0);
  console.log("移出后的云盘提示", await page.locator(".community-join__message").innerText());
  await capture(page, "departed-member-drive-gate");
  console.log("PASS A18 移除成员访问资格后旧成员地址失效，独立管理预览仍能读未删除的对照文件");
}

async function main() {
  assert.equal(base.protocol, "http:");
  assert.equal(base.hostname, "127.0.0.1");
  assert.equal(process.env.PERFECTLY_LIVE_DISPOSABLE, "yes");
  assert.equal((await api("/health")).disposableAcceptanceDatabase, true);
  await mkdir(evidence, { recursive: true });
  const f = await fixtureCommunity();
  await assertAccess(f);
  const browser = await chromium.launch({
    executablePath: process.env.PERFECTLY_E2E_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
  });
  console.log("Chromium", browser.version(), "社区", f.cid, "版本", f.published.currentVersionId);
  const issues = [];
  try {
    await memberPageEvidence(browser, f, issues);
    await visitorEvidence(browser, f);
    const channel = await openChannel(browser, f);
    await verifyRemoval(browser, f, channel);
    await revokedMembership(f, channel.page);
  } catch (error) {
    await Promise.allSettled(browser.contexts().flatMap(context => context.pages()).map((page, i) => capture(page, "failure-" + i)));
    throw error;
  } finally {
    await browser.close();
  }
  assert.deepEqual(issues, [], issues.join("\n"));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
