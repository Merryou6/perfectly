// Run against the isolated Nginx instance described in docs/frontend-delivery.md.
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { createServer } = require("node:http");
const { chromium, expect } = require("@playwright/test");

const site = "https://127.0.0.1:17443";
const list = "/api/v1/communities?page=1&pageSize=4";

async function checkDeployment() {
  const forwarded = new Set();
  const server = createServer((request, response) => {
    if (request.url !== list || request.headers["x-forwarded-proto"] !== "https") {
      response.writeHead(404).end();
      return;
    }
    forwarded.add(list);
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      code: 0, message: "ok", requestId: "deployment-check",
      data: { items: [], page: 1, pageSize: 4, total: 0 },
    }));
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
  } finally {
    await browser?.close();
    server.close();
  }
}

checkDeployment().catch((error) => { console.error(error); process.exitCode = 1; });
