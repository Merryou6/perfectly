// Real H5 and API acceptance. See docs/joint-drive-events.md for storage and prerequisites.
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { readFile, mkdir } = require("node:fs/promises");
const path = require("node:path");
const { setTimeout: sleep } = require("node:timers/promises");
const { chromium } = require("@playwright/test");

const base = new URL(process.env.PERFECTLY_LIVE_BASE || "about:blank");
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || base.protocol !== "http:" || base.hostname !== "127.0.0.1") {
  throw new Error("Use a disposable local Perfectly instance.");
}
const scenario = process.env.PERFECTLY_JOINT_CASE || "all";
assert(["all", "L04", "L05"].includes(scenario));
const run = randomBytes(5).toString("hex");
const output = path.resolve(process.env.PERFECTLY_JOINT_EVIDENCE || ".local/joint-drive-events", run);
const MiB = 1024 ** 2;
const capacityMessage = "社区云盘剩余空间不足";
const authorization = user => user ? { Authorization: "Bearer " + user.token } : {};
const endpoint = route => new URL("/api/v1" + route, base);
const password = "JointFixture12!";

async function api(route, user, data, method = data ? "POST" : "GET", allowConflict = false, retries = 2) {
  const isUpload = data instanceof FormData;
  const response = await fetch(endpoint(route), {
    method, redirect: "error", signal: AbortSignal.timeout(isUpload || method === "DELETE" ? 150000 : 20000),
    headers: { ...authorization(user), ...(data && !isUpload ? { "Content-Type": "application/json" } : {}) },
    body: isUpload ? data : JSON.stringify(data),
  });
  const result = await response.json();
  if (isUpload && response.status === 429 && retries > 0) {
    await sleep((Number(response.headers.get("retry-after")) || 3) * 1000);
    return api(route, user, data, method, false, retries - 1);
  }
  if (allowConflict && response.status === 409) return { conflict: true };
  assert(response.ok && result.code === 0, method + " " + route + " HTTP " + response.status + " " + result.message);
  return result.data;
}
async function waitFor(task, label, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await task();
    if (result) return result;
    await sleep(100);
  } while (Date.now() < deadline);
  assert.fail("等待超时，" + label);
}
const register = role => api("/auth/register", null, { username: "jd_" + role + "_" + run, password });
async function community(admin, owner, code) {
  const { id } = await api("/communities", admin, { name: "云盘验收 " + code + " " + run,
    slug: "jd-" + code.toLowerCase() + "-" + run, ownerId: owner.user.id, joinApprovalRequired: false });
  const root = "/communities/" + id;
  const policy = mode => api(root + "/moderation?scope=CLOUD", owner, { mode }, "PUT");
  await policy("PASS");
  console.log(code, "community", id, "owner", owner.user.id);
  const enable = async (event, script) => {
    const hook = await api(root + "/hooks", owner, { name: code + " " + event, event, script });
    const enabled = await api("/hooks/" + hook.id, owner, { enabled: true, version: hook.version }, "PATCH");
    assert.equal(enabled.enabled, true);
    return async () => {
      const result = await api("/hooks/" + hook.id + "/runs?pageSize=100", owner);
      assert.equal(result.total, result.items.length);
      return result.items.reverse().map(({ info }) => ({ member: info.userId, file: info.logs[0], status: info.status }));
    };
  };
  const upload = async (user, name, bytes, folderId, uploadId = randomUUID()) => {
    const payload = new FormData();
    payload.set("communityId", String(id)); payload.set("purpose", "CLOUD"); payload.set("uploadId", uploadId);
    if (folderId) payload.set("folderId", folderId);
    payload.set("file", bytes, name);
    // Upload admission is released when the previous temporary file has been removed.
    await sleep(150);
    let file = await api("/files", user, payload);
    if (file.status === "PROCESSING") file = await waitFor(async () => {
      const current = await api("/files/" + file.id, user);
      return current.status !== "PROCESSING" && current;
    }, name, 60000);
    assert.equal(file.id, uploadId);
    assert.equal(file.status, "READY", file.error || name);
    assert.equal(file.name, name);
    if (file.kind === "FILE") assert.equal(file.size, bytes.size);
    return file;
  };
  return { id, root, policy, upload, enable };
}

async function capacity(admin, owner) {
  const { root, policy, upload, enable } = await community(admin, owner, "L04");
  const uploader = await register("files");
  await api(root + "/join", uploader, {});
  const quota = async remaining => {
    const { quota } = await api(root + "/drive", owner);
    assert.equal(quota.maxBytes, 10240 * MiB);
    assert.equal(quota.maxBytes - quota.usedBytes, remaining * MiB, "云盘可用字节数");
  };
  const folder = await api(root + "/drive/folders", owner, { name: "容量验收 " + run });
  const folderRoute = root + "/drive/folders/" + folder.id;
  console.log("L04 uploader", uploader.user.id, "folder", folder.id);
  const block = new Blob([Buffer.alloc(MiB, 0x61)]);
  const contents = count => new Blob(Array(count).fill(block), { type: "application/octet-stream" });
  const submit = (name, size, id) => upload(uploader, name + ".bin", contents(size), folder.id, id);
  const inspect = file => api("/files/" + file.id, uploader);
  const review = (file, verdict = "PASS", concurrent = false) => api("/moderation/" + file.moderationId + "/review", owner,
    { targetType: "FILE", verdict, reason: "容量验收" }, "POST", concurrent);
  const checkReviews = async (files, statuses) => {
    const values = await Promise.all(files.map(inspect));
    assert.deepEqual(values.map(item => item.reviewStatus), statuses);
    return values;
  };
  try {
    await quota(10240);
    // Real payloads make this runnable without any direct database access or quota overrides.
    for (let index = 1; index <= 51; index++) {
      const file = await submit("reserve-" + index, index === 51 ? 140 : 200);
      assert.equal(file.reviewStatus, "PUBLISHED");
      if (index % 10 === 0) console.log("L04 reserved MiB", index * 200);
    }
    await quota(100);
    await policy("MANUAL");
    const runs = await enable("AFTER_FILE_UPLOAD", "console.log(file.id)");
    const checkEvents = async files => {
      await waitFor(async () => (await runs()).length >= files.length, "E17日志");
      assert.deepEqual(await runs(), files.map(file => ({ member: uploader.user.id, file: file.id, status: "SUCCESS" })));
    };
    const a = await submit("A", 80), b = await submit("B", 70), c = await submit("C", 15);
    const group = [a, b, c];
    await checkReviews(group, ["PENDING", "PENDING", "PENDING"]);
    await quota(100);
    await checkEvents([]);
    await review(a);
    await quota(20);
    const [, rejected] = await checkReviews(group, ["PUBLISHED", "HIDDEN", "PENDING"]);
    assert.equal(rejected.error, capacityMessage);
    const record = await api("/moderation/" + b.moderationId + "?targetType=FILE", owner);
    assert.equal(record.records[0].source, "RULE");
    assert.equal(record.records[0].result, "HIDE");
    assert.equal(record.records[0].reason, capacityMessage);
    const notices = (await api("/notifications?pageSize=100", uploader)).items.filter(item => item.kind === "MODERATION_REVIEW"
      && item.data?.targetType === "FILE" && item.data.targetId === b.moderationId && item.data.reason === capacityMessage);
    assert.equal(notices.length, 1);
    await checkEvents([a]);
    console.log("PASS L04 100MiB → 20MiB", group.map(f => [f.id, f.size / MiB]), "PUBLISHED/HIDDEN/PENDING", capacityMessage, "E17=1");
    await submit("A", 80, a.id);
    await review(a);
    await review(a, "HIDE");
    await quota(100);
    await checkReviews(group, ["HIDDEN", "HIDDEN", "PENDING"]);
    await review(a);
    await quota(20);
    await checkReviews(group, ["PUBLISHED", "HIDDEN", "PENDING"]);
    await checkEvents([a]);
    const duplicate = await Promise.all([review(c, "PASS", true), review(c, "PASS", true)]);
    assert(duplicate.some(row => row.success));
    await quota(5);
    await checkEvents([a, c]);
    console.log("PASS L04 上传重试、重复通过、隐藏恢复和同文件并发审批，余额5MiB，E17=2");
    await review(a, "HIDE");
    await quota(85);
    const competing = [await submit("D", 60), await submit("E", 55)];
    await checkReviews(competing, ["PENDING", "PENDING"]);
    await Promise.all(competing.map(item => review(item, "PASS", true)));
    const final = await Promise.all(competing.map(inspect));
    assert.deepEqual(final.map(f => f.reviewStatus).sort(), ["HIDDEN", "PUBLISHED"]);
    assert.equal(final.find(f => f.reviewStatus === "HIDDEN").error, capacityMessage);
    const winner = final.find(f => f.reviewStatus === "PUBLISHED");
    await quota(85 - winner.size / MiB);
    await checkEvents([a, c, winner]);
    console.log("PASS L04 两份文件并发争用85MiB", winner.name, "published, remaining MiB", 85 - winner.size / MiB, "E17=3");
  } finally {
    const preview = await api(folderRoute + "/deletion-preview", owner);
    await api(folderRoute, owner, { revision: preview.revision }, "DELETE");
    await quota(10240);
    console.log("L04 cleaned", preview.files, "files, usedBytes=0");
  }
}

async function refuse(url, user) {
  const response = await fetch(url, { headers: authorization(user), redirect: "error", signal: AbortSignal.timeout(10000) });
  assert([403, 404].includes(response.status), "退会后仍可读取 " + new URL(url).pathname + " HTTP " + response.status);
  assert(!response.headers.has("content-disposition"));
  assert.notEqual((await response.json()).code, 0);
}
async function signIn(page, account) {
  const button = name => page.getByRole("button", { name, exact: true });
  await page.goto(base.href);
  await button("登录").click();
  await page.getByLabel("用户名", { exact: true }).fill(account.user.username);
  await page.getByLabel("密码", { exact: true }).fill(password);
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
  return button;
}

async function downloads(admin, owner) {
  const { id, root, upload, enable } = await community(admin, owner, "L05");
  const files = [];
  for (const name of ["01.txt", "02.txt", "03.txt"]) {
    const bytes = Buffer.from(name + "\n" + randomBytes(32).toString("hex"));
    const file = await upload(owner, name, new Blob([bytes], { type: "text/plain" }));
    assert.equal(file.reviewStatus, "PUBLISHED");
    files.push({ ...file, bytes });
  }
  const fixture = async (file, type) => new Blob([await readFile(path.resolve(__dirname, "../fixtures", file))], { type });
  const image = await upload(owner, "04.png", await fixture("sample-image.png", "image/png"));
  const video = await upload(owner, "05.webm", await fixture("sample-video.webm", "video/webm"));
  assert.equal(image.kind, "IMAGE"); assert.equal(video.mimeType, "video/mp4");
  const runs = await enable("BEFORE_FILE_DOWNLOAD", 'console.log(file.id); if (file.name === "02.txt") { alert("第二份文件暂不开放"); return false; }');
  const expected = [];
  await mkdir(output, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  console.log("L05 Chromium", browser.version(), "evidence", output);
  try {
    for (const width of [375, 768, 1440]) {
      const reader = await register("r" + width);
      await api(root + "/join", reader, {});
      const context = await browser.newContext({ acceptDownloads: true, viewport: { width, height: width === 375 ? 812 : 900 },
        permissions: ["clipboard-read", "clipboard-write"], hasTouch: width === 375 });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const save = part => page.screenshot({ path: path.join(output, width + "-" + part + ".png") });
      const downloads = [], responses = [], errors = [];
      page.on("pageerror", error => errors.push(error.message));
      page.on("download", download => downloads.push(download));
      page.on("response", response => {
        const match = /^\/api\/v1\/files\/([^/]+)\/download$/.exec(new URL(response.url()).pathname);
        if (match) responses.push([match[1], response.status()]);
      });
      try {
        const button = await signIn(page, reader);
        await page.goto(base.origin + "/#/pages/community-files/index?communityId=" + id);
        const check = file => page.getByRole("checkbox", { name: "选择 " + file.name, exact: true });
        for (const file of files) await check(file).check();
        await page.getByText("已选3项", { exact: true }).waitFor();
        await button("下载").click();
        const summary = page.locator(".drive-results");
        await summary.filter({ hasText: "02.txt：第二份文件暂不开放" }).waitFor();
        assert.match(await summary.innerText(), /已发起下载2项/);
        await waitFor(() => downloads.length >= 2, "浏览器下载事件");
        assert.deepEqual(responses, files.map((file, index) => [file.id, index === 1 ? 403 : 200]));
        assert.deepEqual(downloads.map(item => item.suggestedFilename()).sort(), ["01.txt", "03.txt"]);
        for (const item of downloads) {
          const file = files.find(row => row.name === item.suggestedFilename());
          assert.deepEqual(await readFile(await item.path()), file.bytes);
        }
        assert.deepEqual(await Promise.all(files.map(file => check(file).isChecked())), [false, true, false]);
        expected.push(...files.map((file, index) => ({ file: file.id, member: reader.user.id, status: index === 1 ? "DENIED" : "SUCCESS" })));
        assert.deepEqual(await runs(), expected);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
        await save("downloads");
        await button("取消选择").click();
        await button("更多 " + image.name).click();
        await button("复制链接").click();
        await summary.filter({ hasText: "已复制文件链接" }).waitFor();
        const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
        assert.equal(link.origin, base.origin);
        assert.equal(new URLSearchParams(link.hash.split("?")[1]).get("fileId"), image.id);
        const open = async file => {
          if (width === 375) await button(file.name).tap();
          else await button(file.name).dblclick();
        };
        await open(image);
        const picture = page.getByRole("dialog", { name: "图片预览" }).locator("img");
        await picture.waitFor();
        await picture.evaluate(element => element.decode());
        const imageUrl = await picture.evaluate(element => element.currentSrc);
        assert.equal(new URL(imageUrl).pathname, "/api/v1/files/" + image.id + "/content");
        await save("image");
        await button("关闭大图").click();
        await picture.waitFor({ state: "detached" });
        await open(video);
        const player = page.getByRole("dialog", { name: "视频预览" }).locator("video");
        await player.waitFor();
        await player.evaluate(async element => { element.muted = true; await element.play(); });
        await waitFor(() => player.evaluate(element => element.videoWidth > 0 && element.currentTime > 0.05), "实际播放视频");
        const videoUrl = await player.evaluate(element => element.currentSrc);
        assert.equal(new URL(videoUrl).pathname, "/api/v1/files/" + video.id + "/content");
        await save("video");
        await button("关闭视频预览").click();
        await player.waitFor({ state: "detached" });
        const range = await fetch(videoUrl, { headers: { Range: "bytes=0-32" }, signal: AbortSignal.timeout(10000) });
        assert.equal(range.status, 206);
        assert.equal((await range.arrayBuffer()).byteLength, 33);
        await page.goto(link.href); await page.reload();
        await picture.waitFor();
        await picture.evaluate(element => element.decode());
        assert.equal(new URL(await picture.evaluate(element => element.currentSrc)).pathname, new URL(imageUrl).pathname);
        await button("关闭大图").click();
        await picture.waitFor({ state: "detached" });
        assert.deepEqual(await runs(), expected);
        await api(root + "/leave", reader, {});
        for (const url of [imageUrl, videoUrl]) await refuse(url);
        await refuse(endpoint("/files/" + files[0].id + "/download"), reader);
        await refuse(endpoint("/files/" + video.id + "/access"), reader);
        await refuse(endpoint(root + "/drive"), reader);
        await page.reload();
        await page.getByRole("heading", { name: "你还没有加入社区" }).waitFor();
        assert.equal(await page.locator(".drive-file-area, .channel-media-viewer").count(), 0);
        await save("left");
        assert.equal(downloads.length, 2);
        assert.deepEqual(await runs(), expected);
        assert.deepEqual(errors, []);
        console.log("PASS L05", width, "reader", reader.user.id, "200/403/200 逐字节匹配，预览、播放及206不计下载，退会旧地址失效，E18累计", expected.length);
      } catch (error) {
        await save("error").catch(() => {});
        throw error;
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
}

async function main() {
  const health = await api("/health");
  assert.equal(health.service, "perfectly-api");
  assert.equal(health.disposableAcceptanceDatabase, true, "Refusing to write without the isolated database marker");
  console.log("run", run, base.origin);
  const admin = await api("/auth/login", null, { username: "admin", password: "demo12345" });
  const owner = await register("owner");
  if (scenario !== "L05") await capacity(admin, owner);
  if (scenario !== "L04") await downloads(admin, owner);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
