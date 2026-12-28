// Run against the isolated Nginx instance described in docs/frontend-delivery.md.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createServer } = require("node:http");
const { chromium, expect } = require("@playwright/test");

const site = "https://127.0.0.1:17443";
const list = "/api/v1/communities?page=1&pageSize=4";
const users = {
  "first-tab": { id: 1, username: "first", displayName: "第一个账号", avatarUrl: null, role: "USER", status: "ACTIVE" },
  "second-tab": { id: 2, username: "second", displayName: "第二个账号", avatarUrl: null, role: "USER", status: "ACTIVE" },
};
const envelope = (data) => ({ code: 0, message: "ok", requestId: "deployment-check", data });

async function checkSharedSession(browser, width) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 900 } });
  let release;
  try {
    const first = await context.newPage();
    await first.addInitScript(() => localStorage.setItem("perfectly_token", JSON.stringify({ data: "first-tab" })));
    await first.goto(site);
    await first.getByRole("button", { name: "个人中心，第一个账号" }).click();
    await first.getByRole("button", { name: "编辑主页" }).click();
    const nickname = first.getByLabel("昵称", { exact: true });
    await expect(nickname).toHaveValue("第一个账号");
    await nickname.fill("上一个账号的编辑");

    const held = new Promise((resolve) => { release = resolve; });
    await first.route("**/api/v1/users/me/profile", async (route) => {
      if (route.request().method() !== "PATCH") return route.continue();
      await held;
      await route.fulfill({ json: envelope({ ...users["first-tab"], displayName: "上一个账号的编辑" }) }).catch((error) => {
        if (!/abort|interception/i.test(String(error))) throw error;
      });
    });
    const request = first.waitForRequest("**/api/v1/users/me/profile");
    await first.getByRole("button", { name: "保存资料" }).click();
    assert.equal((await request).headers().authorization, "Bearer first-tab");

    const second = await context.newPage();
    await second.goto(site);
    await second.evaluate(() => localStorage.setItem("perfectly_token", JSON.stringify({ data: "second-tab" })));
    await expect(nickname).toHaveValue("第二个账号");
    release();
    await expect(nickname).toHaveValue("第二个账号");
    assert.equal(await first.evaluate(() => JSON.parse(localStorage.getItem("perfectly_token")).data), "second-tab");

    await second.evaluate(() => localStorage.removeItem("perfectly_token"));
    await expect(first.getByLabel("用户名", { exact: true })).toBeVisible();
    console.log(`Shared login, delayed profile save and logout passed at ${width}px.`);
  } finally {
    release?.();
    await context.close();
  }
}

async function checkDeployment() {
  const forwarded = new Set();
  const server = createServer((request, response) => {
    const own = request.url === "/api/v1/users/me/profile";
    const profile = own ? users[request.headers.authorization?.slice("Bearer ".length)]
      : Object.values(users).find(({ id }) => request.url === "/api/v1/users/" + id + "/profile");
    if (profile && request.headers["x-forwarded-proto"] === "https") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(envelope({ ...profile, bio: null, coverUrl: null, birthday: null, gender: null,
        ...(own ? { birthDate: null } : {}), interests: [], pinnedPostId: null })));
      return;
    }
    if (request.url === "/api/v1/auth/me" && request.headers["x-forwarded-proto"] === "https") {
      const user = users[request.headers.authorization?.slice("Bearer ".length)];
      if (!user) {
        response.writeHead(401).end();
        return;
      }
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(envelope(user)));
      return;
    }
    if (request.url !== list || request.headers["x-forwarded-proto"] !== "https") {
      response.writeHead(404).end();
      return;
    }
    forwarded.add(list);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(envelope({ items: [], page: 1, pageSize: 4, total: 0 })));
  });
  server.on("upgrade", (request, socket) => {
    const key = request.headers["sec-websocket-key"];
    if (!key || request.headers["x-forwarded-proto"] !== "https") return socket.destroy();
    forwarded.add(request.url);
    const accept = createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    socket.write([
      "HTTP/1.1 101 Switching Protocols", "Upgrade: websocket", "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`, "", "",
    ].join("\r\n"));
    socket.on("error", () => socket.destroy());
    socket.on("data", () => socket.end());
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject).listen(17300, "127.0.0.1", resolve);
  });
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.PERFECTLY_E2E_CHANNEL || undefined });
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(site);
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await expect(page.getByLabel("用户名", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/#\/pages\/login\/index/);
    await page.reload();
    await expect(page.getByLabel("密码", { exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => typeof window.perfectlyMock), "undefined");
    for (const path of ["/ws", "/ws/check"]) {
      await page.evaluate((path) => new Promise((resolve, reject) => {
        const socket = new WebSocket(`wss://${location.host}${path}`);
        const timer = setTimeout(() => { socket.close(); reject(new Error(path)); }, 5000);
        socket.onerror = () => { clearTimeout(timer); reject(new Error(path)); };
        socket.onopen = () => { clearTimeout(timer); socket.close(); resolve(); };
      }), path);
    }
    assert.equal((await page.request.get(site + "/js/missing.js")).status(), 404);
    assert.deepEqual(forwarded, new Set([list, "/ws", "/ws/check"]));
    assert.deepEqual(errors, []);
    console.log(`HTTPS, hash refresh, static assets, API and WSS passed in ${browser.version()}.`);
    for (const width of [375, 768, 1440]) await checkSharedSession(browser, width);
  } finally {
    await browser?.close();
    server.close();
  }
}

checkDeployment().catch((error) => { console.error(error); process.exitCode = 1; });
