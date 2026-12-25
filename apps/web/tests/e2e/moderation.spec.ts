import { openAdminPage } from "./admin-navigation";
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
  const row = page.getByRole("list", { name: "审核内容列表" }).getByRole("listitem").filter({ hasText: "需要人工复核的路线" });
  await row.getByRole("button", { name: /查看帖子/ }).click();
  const detail = page.getByRole("region", { name: "审核详情" });
  await detail.locator("summary").filter({ hasText: "模型调用记录" }).click();
  await expect(detail).toContainText("模型审核完成 · 高风险");
  await expect(detail).toContainText("模拟标签");
  const image = detail.getByRole("img", { name: "sample-image.png" });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBe(160);
  await detail.getByLabel("处置原因").fill("已检查正文，允许公开");
  await fault(page, { method: "POST", path: await row.getByRole("button").getAttribute("aria-label").then((label) =>
    "/management/moderation/posts/" + label?.match(/\d+/)?.[0] + "/review"), failure: "network" });
  await detail.getByRole("button", { name: "通过", exact: true }).click();
  await expect(detail.getByRole("alert")).toContainText("网络请求失败");
  await expect(detail.getByLabel("处置原因")).toHaveValue("已检查正文，允许公开");
  await detail.getByRole("button", { name: "通过", exact: true }).click();
  await expect(row).toHaveCount(0);
  await chooseDropdown(page.getByRole("combobox", { name: "内容状态" }), "PUBLISHED");
  await row.getByRole("button").click();
  await detail.locator("summary").filter({ hasText: "处置记录" }).click();
  await detail.locator("summary").filter({ hasText: "模型调用记录" }).click();
  await expect(detail).toContainText("人工复核 · 通过");
  await expect(detail).toContainText("模型审核完成 · 高风险");
  await page.getByRole("button", { name: "返回社区", exact: true }).click();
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
    await openAdminPage(page, "审核策略");
    await expect(page.getByRole("navigation", { name: "社区管理导航" }).getByRole("button", { name: "词库与拦截" })).toHaveCount(0);
    const flow = page.getByRole("region", { name: "审核流程", exact: true });
    const checkStages = async () => {
      const buttons = flow.getByRole("button");
      await expect(buttons).toHaveCount(3);
      expect(await buttons.evaluateAll(nodes => new Set(nodes.map(node => node.getBoundingClientRect().top)).size)).toBe(1);
    };
    await checkStages();
    const wordsStep = flow.getByRole("button", { name: /^词库检查/ });
    const modeStep = flow.getByRole("button", { name: /^审核方式/ });
    await wordsStep.focus();
    await page.keyboard.press("Tab");
    await expect(modeStep).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(modeStep).toHaveAttribute("aria-pressed", "true");
    const posts = page.getByRole("region", { name: "帖子审核", exact: true });
    const fallback = { name: "模型失败且无拦截命中", exact: true };
    await expect(posts.getByText("固定系统提示词", { exact: true })).toBeVisible();
    await expect(posts.locator("pre").first()).toBeHidden();
    await posts.getByRole("button", { name: "新增规则" }).click();
    await expect(posts.getByText("未保存", { exact: true })).toBeVisible();
    await expect(page.getByText("试跑依据 · 模型审核（不含未保存的修改）")).toBeVisible();
    await posts.getByLabel("规则 R1", { exact: true }).fill("示例：讨论步行路线判为低风险。");
    await posts.getByText("预览拼接后的提示词", { exact: true }).click();
    await expect(posts.locator("details[open] pre")).toContainText('"id":"R1"');
    await chooseDropdown(posts.getByRole("combobox", fallback), "REVIEW");
    await posts.getByRole("button", { name: "保存帖子审核策略" }).click();
    await expect(posts.getByRole("status")).toHaveText("已保存");
    await page.getByRole("button", { name: "社区云盘", exact: true }).click();
    const cloud = page.getByRole("region", { name: "云盘审核", exact: true });
    await expect(cloud.getByRole("combobox", fallback)).toHaveText("通过");
    await expect(cloud.getByLabel("规则 R1", { exact: true })).toHaveCount(0);
    await cloud.getByRole("radio", { name: "固定人工审核" }).check();
    await cloud.getByRole("button", { name: "保存云盘审核策略" }).click();
    await expect(cloud.getByRole("status")).toHaveText("已保存");
    await checkStages();
    const simulator = page.getByRole("region", { name: "模拟提交" });
    await expect(simulator.getByLabel("模拟模型返回")).toHaveCount(0);
    await simulator.getByRole("button", { name: "填入示例" }).click();
    await simulator.getByRole("button", { name: "试跑审核" }).click();
    await expect(simulator.getByRole("status")).toContainText("词库通过后直接进入待审队列");
    await page.getByRole("button", { name: /^词库检查/ }).click();
    await page.getByRole("button", { name: "新建词条" }).click();
    await page.getByLabel("词条", { exact: true }).fill("路线样本");
    await chooseDropdown(page.getByRole("combobox", { name: "命中处理", exact: true }), "BLOCK");
    await page.getByRole("button", { name: "保存词条" }).click();
    await expect(page.getByRole("list", { name: "词条列表" })).toContainText("路线样本 · 拦截提交");
    await simulator.getByLabel("共享文件名").fill("路线样本.pdf");
    await simulator.getByRole("button", { name: "试跑审核" }).click();
    await expect(simulator.getByRole("status")).toContainText("拦截提交");
    await page.getByRole("button", { name: "帖子与评论", exact: true }).click();
    await page.getByRole("button", { name: /^审核方式/ }).click();
    await expect(posts.getByRole("combobox", fallback)).toHaveText("转人工审核");
    await expect(posts.getByLabel("规则 R1", { exact: true })).toHaveValue("示例：讨论步行路线判为低风险。");
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole("button", { name: "返回社区", exact: true }).click();
    await page.locator(".compose-prompt").click();
    await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("文本规则检查");
    await page.locator("textarea").fill("这是路线样本。");
    await page.locator(".publish-footer").getByRole("button", { name: "发布帖子" }).click();
    await expect(page.getByRole("alert")).toContainText("内容未通过文本检查");
    await expect(page.locator("textarea")).toHaveValue("这是路线样本。");
  });
}
