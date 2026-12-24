const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");

const base = process.env.PERFECTLY_LIVE_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1" || new URL(base).protocol !== "http:") {
  throw new Error("Use a disposable local Perfectly instance.");
}

async function api(path, { token, data, method = data ? "POST" : "GET", status } = {}) {
  const res = await fetch(`${base}/api/v1${path}`, {
    method, redirect: "error", signal: AbortSignal.timeout(5000), headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await res.json();
  if (status) { assert.equal(res.status, status, json.message); return json; }
  assert.equal(json.code, 0, `${method} ${path}: ${json.message}`);
  return json.data;
}

async function browserLogin(page, username) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
}

// Capture the real snapshot first, then hold it open while live activity changes its rows.
async function holdHistory(page, url) {
  let release, captured, failed;
  const waitForSnapshot = new Promise((resolve, reject) => { captured = resolve; failed = reject; });
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(url, async (route) => {
    try {
      const snapshot = await route.fetch();
      captured((await snapshot.json()).data);
      await gate;
      await route.fulfill({ response: snapshot });
    } catch (error) { failed(error); }
  }, { times: 1 });
  return { waitForSnapshot, release };
}

async function main() {
  const health = await api("/health");
  assert.equal(health.service, "perfectly-api");
  assert.equal(health.disposableAcceptanceDatabase, true, "Refusing to write without the isolated database marker");
  const [owner, directory] = await Promise.all([
    api("/auth/login", { data: { username: "momo", password: "demo12345" } }),
    api("/communities?pageSize=10"),
  ]);
  const { id } = directory.items.find(({ slug }) => slug === "city-walk");
  const token = owner.token;
  const channels = await api(`/communities/${id}/channel-directory`, { token });
  const channel = await api(`/communities/${id}/channels`, {
    token, data: { groupId: channels.groups[0].id, kind: "TEXT", name: `历史游标${Date.now().toString().slice(-8)}`, memberOnly: false },
  });
  const root = `/communities/${id}/channels/${channel.id}/messages`;
  const route = `${base}/#/pages/channels/index?communityId=${id}`;
  // A legacy memberOnly=false flag cannot grant community access.
  const outsider = await api("/auth/register", { data: { username: "history" + Date.now(), password: "HistoryTest123!" } });
  await api(root + "?pageSize=30", { token: outsider.token, status: 403 });
  await api(root, { token: outsider.token, data: { body: "未加入社区" }, status: 403 });
  const labels = (n) => `按序回读 ${String(n).padStart(2, "0")}`;
  const send = (n) => api(root, { token, data: { body: labels(n) } });
  const remove = (row) => api(`${root}/${row.id}/remove`, { token, data: { reason: "本地历史游标验证" } });
  const rows = [null];
  for (let n = 1; n <= 36; n++) {
    rows[n] = await send(n);
    assert.equal(rows[n].status, "PUBLISHED");
  }

  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await browserLogin(page, "demo");
    await page.goto(route);
    const room = page.getByRole("navigation", { name: "社区频道" }).getByRole("button", { name: new RegExp(channel.name) });
    const msg = (n) => page.getByText(labels(n), { exact: true });
    const more = page.getByRole("button", { name: "加载更早消息", exact: true });
    const first = await holdHistory(page, `${base}/api/v1${root}?pageSize=30`);
    try {
      await room.click();
      assert.equal((await first.waitForSnapshot).nextBeforeId, rows[7].id);
      await send(37);
      await expect(msg(37)).toBeVisible();
    } finally { first.release(); }
    await expect(msg(7)).toBeVisible();
    await expect(msg(6)).toHaveCount(0);

    // Offset pagination would duplicate or skip rows here; the boundary itself is removed.
    await remove(rows[7]);
    await send(38);
    await expect(msg(7)).toHaveCount(0);
    await expect(msg(38)).toBeVisible();

    const older = await holdHistory(page, `${base}/api/v1${root}?pageSize=30&beforeId=${rows[7].id}`);
    try {
      await more.click();
      const snapshot = await older.waitForSnapshot;
      assert.deepEqual(snapshot.items.map((row) => row.id), [6, 5, 4, 3, 2, 1].map((n) => rows[n].id));
      assert.equal(snapshot.nextBeforeId, null);
      await remove(rows[5]);
      await api(`${root}/${rows[4].id}`, { token, method: "PATCH", data: { body: "旧消息实时编辑结果" } });
      await expect(page.getByText("旧消息实时编辑结果", { exact: true })).toHaveCount(1);
    } finally { older.release(); }
    for (const n of [1, 2, 3, 6, 8, 36, 37, 38]) await expect(msg(n)).toHaveCount(1);
    for (const n of [4, 5, 7]) await expect(msg(n)).toHaveCount(0);
    await expect(more).toHaveCount(0);

    // A full reload starts with a fresh first-page cursor and reaches all older visible messages.
    await page.reload();
    await room.click();
    await expect(msg(38)).toBeVisible();
    await expect(msg(1)).toHaveCount(0);
    await more.click();
    await expect(msg(1)).toHaveCount(1);
    await expect(msg(5)).toHaveCount(0);
    await expect(page.getByText("旧消息实时编辑结果", { exact: true })).toHaveCount(1);
    await expect(more).toHaveCount(0);

    const legacy = await api(`${root}?page=2&pageSize=2`, { token });
    assert.equal(legacy.page, 2);
    assert.deepEqual(legacy.items.map((row) => row.id), [rows[36].id, rows[35].id]);
    await api(`${root}?beforeId=0`, { token, status: 400 });
    await api(`${root}?page=2&beforeId=${rows[7].id}`, { token, status: 400 });
    console.log("PASS channel cursor: live appends, removed cursor, delayed snapshot vs live review/edit, reload, and legacy REST compatibility");
  } finally { await browser.close(); }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
