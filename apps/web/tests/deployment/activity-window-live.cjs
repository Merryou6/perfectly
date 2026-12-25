const assert = require("node:assert/strict");
const { chromium, expect } = require("@playwright/test");
const base = process.env.PERFECTLY_LIVE_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1") throw Error("Use a disposable local Perfectly instance.");
async function api(path, { token, data } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method: data ? "POST" : "GET", headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const json = await response.json(); assert.equal(json.code, 0, json.message); return json.data;
}
(async () => {
  const { token } = await api("/auth/login", { data: { username: "demo", password: "demo12345" } });
  const { id } = (await api("/communities")).items.find((item) => item.slug === "city-walk");
  const section = (await api(`/communities/${id}`,{token})).sections.find(({ name }) => name === "日常");
  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  try {
    const page = await browser.newPage();
    await require("./decoration-templates.cjs").login(page,"momo");
    const open = new Date(Date.now() + 6500).toISOString();
    const close = new Date(Date.now() + 12000).toISOString();
    const post = await api("/posts", { token, data: {
      communityId: id, sectionId: section.id, title: `竞猜自动状态 ${Date.now()}`, body: "本地验收自动状态",
      postType: "PREDICTION", special: { topic: "哪项会胜出", options: ["甲", "乙"], startsAt: open, endsAt: close, resultsVisibility: "AFTER_CLOSE" },
    } });
    await page.goto(`${base}/#/pages/post-detail/index?id=${post.id}`);
    const activity = page.getByRole("region", { name: "竞猜", exact: true });
    await expect(activity.getByText("竞猜 · 未开始", { exact: true })).toBeVisible();
    await expect(activity.getByRole("timer")).toContainText("距开始");
    await expect(activity.getByText("竞猜 · 进行中", { exact: true })).toBeVisible({ timeout: 9000 });
    await expect(activity.getByRole("timer")).toContainText("距截止");
    await expect(activity.getByRole("button", { name: "提交预测" })).toBeVisible();
    await expect(activity.getByText("竞猜 · 已结束", { exact: true })).toBeVisible({ timeout: 9500 });
    await expect(activity.getByText("已截止，等待公布答案")).toBeVisible();
    await expect(activity.getByRole("button", { name: "提交预测" })).toHaveCount(0);
    console.log("PASS member countdown and automatic scheduled → open → closed transitions");
  } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
