import { chooseDropdown } from "../dropdown.cjs";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import type { MockScenario } from "../../src/mocks/transport";

async function login(page: Page, username: string) {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

const fault = (page: Page, scenario: MockScenario) =>
  page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);

test("pending publication and manual history agree across roles", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const issues: string[] = [];
  page.on("pageerror", (err) => issues.push(err.message));
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
    issues.push(route.request().url());
    return route.abort();
  });
  console.log(`${browser.browserType().name()} ${browser.version()}, 1440px`);
  await page.goto("/");
  await login(page, "demo");
  await page.locator(".compose-prompt").click();
  await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("需要人工复核的路线");
  await page.locator("textarea").fill("这条路线先经过车站，再往北走。");
  const picker = page.getByLabel("图片", { exact: true });
  await expect(picker).toBeEnabled();
  await picker.setInputFiles(path.resolve(__dirname, "../fixtures/sample-image.png"));
  await expect(page.getByText("已上传", { exact: true })).toBeVisible();
  await fault(page, { method: "POST", path: "/posts", moderation: { status: "SUCCESS", risk: "HIGH", labels: ["模拟标签"] } });
  await page.locator(".publish-footer").getByRole("button", { name: "发布帖子" }).click();
  await expect(page.getByText("内容等待人工审核", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await page.locator(".taro_page_show").getByRole("button", { name: "退出登录" }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
  await expect(page.locator(".post-card").filter({ hasText: "需要人工复核的路线" })).toHaveCount(0);
  await login(page, "momo");
  await page.getByRole("button", { name: "社区管理", exact: true }).click();
  await page.getByRole("button", { name: "内容审核", exact: true }).click();
  const row = page.getByRole("list", { name: "审核内容列表" }).getByRole("listitem").filter({ hasText: "需要人工复核的路线" });
  await row.getByRole("button", { name: /查看帖子/ }).click();
  const detail = page.getByRole("region", { name: "审核详情" });
  await expect(detail).toContainText("SUCCESS · HIGH");
  await expect(detail).toContainText("模拟标签");
  const image = detail.getByRole("img", { name: "sample-image.png" });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(160);
  await detail.getByLabel("处置原因").fill("已检查正文，允许公开");
  await fault(page, { method: "POST", path: await row.getByRole("button").textContent().then((label) =>
    "/management/moderation/posts/" + label?.match(/\d+/)?.[0] + "/review"), failure: "network" });
  await detail.getByRole("button", { name: "提交处置" }).click();
  await expect(detail.getByRole("alert")).toContainText("网络请求失败");
  await expect(detail.getByLabel("处置原因")).toHaveValue("已检查正文，允许公开");
  await detail.getByRole("button", { name: "提交处置" }).click();
  await expect(detail).toContainText("人工复核 · 通过");
  await expect(detail).toContainText("SUCCESS · HIGH");
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await expect(page.locator(".post-card").filter({ hasText: "需要人工复核的路线" })).toBeVisible();
  expect(issues).toEqual([]);
});

for (const width of [375, 768, 1440]) {
  test(`community moderation policy and words at ${width}px`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.goto("/");
    await login(page, "momo");
    await page.getByRole("button", { name: "社区管理", exact: true }).click();
    await page.getByRole("button", { name: "审核策略", exact: true }).click();
    const posts = page.getByRole("region", { name: "帖子审核", exact: true });
    const cloud = page.getByRole("region", { name: "云盘审核", exact: true });
    const fallback = { name: "模型失败且无拦截命中", exact: true };
    await chooseDropdown(posts.getByRole("combobox", fallback), "REVIEW");
    await posts.getByRole("button", { name: "保存帖子审核策略" }).click();
    await expect(posts.getByRole("status")).toHaveText("已保存");
    await expect(cloud.getByRole("combobox", fallback)).toHaveText("通过");
    await chooseDropdown(cloud.getByRole("combobox", fallback), "REJECT");
    await cloud.getByRole("button", { name: "保存云盘审核策略" }).click();
    await expect(cloud.getByRole("status")).toHaveText("已保存");
    await page.getByRole("button", { name: "社区词条", exact: true }).click();
    await page.getByRole("button", { name: "新建词条" }).click();
    await page.getByLabel("词条", { exact: true }).fill("路线样本");
    await chooseDropdown(page.getByRole("combobox", { name: "命中处理", exact: true }), "BLOCK");
    await page.getByRole("button", { name: "保存词条" }).click();
    await expect(page.getByRole("list", { name: "词条列表" })).toContainText("路线样本 · 拦截提交");
    await page.getByRole("button", { name: "审核策略", exact: true }).click();
    await expect(posts.getByRole("combobox", fallback)).toHaveText("转人工审核");
    await expect(cloud.getByRole("combobox", fallback)).toHaveText("驳回");
    const [postColumn, cloudColumn] = await Promise.all([posts.boundingBox(), cloud.boundingBox()]);
    expect(postColumn).not.toBeNull();
    expect(cloudColumn).not.toBeNull();
    if (width === 375) expect(cloudColumn!.y).toBeGreaterThan(postColumn!.y);
    else expect(cloudColumn!.x).toBeGreaterThan(postColumn!.x);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole("button", { name: "返回", exact: true }).click();
    await page.locator(".compose-prompt").click();
    await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("文本规则检查");
    await page.locator("textarea").fill("这是路线样本。");
    await page.locator(".publish-footer").getByRole("button", { name: "发布帖子" }).click();
    await expect(page.getByRole("alert")).toContainText("内容未通过文本检查");
    await expect(page.locator("textarea")).toHaveValue("这是路线样本。");
  });
}
