import { openAdminPage } from "./admin-navigation";
import { expect, test, type Page } from "@playwright/test";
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

test("platform actor checks, account status, and scoped appointments", async ({ page, browser }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const issues: string[] = [];
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
    issues.push(route.request().url());
    return route.abort();
  });
  page.on("pageerror", (err) => issues.push(err.message));
  console.log(`${browser.browserType().name()} ${browser.version()}, 1440px`);
  await page.goto("/");
  await login(page, "admin");
  await page.getByRole("button", { name: "平台管理", exact: true }).click();
  const main = page.getByRole("main").filter({ has: page.getByRole("heading", { name: "平台管理", exact: true }) });
  await main.getByRole("button", { name: "查看用户 admin", exact: true }).click();
  await expect(main.getByText("不能停用或删除最后一位可用的平台管理员")).toBeVisible();
  await main.getByLabel("用户名", { exact: true }).fill("newbie");
  await main.getByRole("button", { name: "查询用户" }).click();
  await expect(main.getByRole("list", { name: "用户列表" }).getByRole("listitem")).toHaveCount(1);
  await main.getByRole("button", { name: "查看用户 newbie", exact: true }).click();
  const detail = main.getByRole("region", { name: "用户详情" });
  await detail.getByLabel("处理原因").fill("临时禁用");
  await fault(page, { method: "PATCH", path: "/management/platform/users/4", failure: "network" });
  await detail.getByRole("button", { name: "提交账号操作" }).click();
  await page.locator(".taro-model__confirm").getByText("禁用账号", { exact: true }).click();
  await expect(detail.getByRole("alert")).toContainText("网络请求失败");
  await expect(detail.getByLabel("处理原因")).toHaveValue("临时禁用");
  await detail.getByRole("button", { name: "提交账号操作" }).click();
  await page.locator(".taro-model__confirm").getByText("禁用账号", { exact: true }).click();
  await expect(main.getByRole("list", { name: "用户列表" })).toContainText("已禁用");
  await detail.getByLabel("处理原因").fill("解除限制");
  await detail.getByRole("button", { name: "提交账号操作" }).click();
  await page.locator(".taro-model__confirm").getByText("解禁账号", { exact: true }).click();
  await expect(main.getByRole("list", { name: "用户列表" })).toContainText("正常");

  await main.getByRole("button", { name: "平台社区" }).click();
  await main.getByRole("button", { name: "新建社区" }).click();
  await main.getByLabel("社区名称", { exact: true }).fill("浏览器自习室");
  await main.getByLabel("社区标识", { exact: true }).fill("browser-study-room");
  await main.getByRole("button", { name: "创建社区" }).click();
  const community = main.getByRole("region", { name: "平台社区详情" });
  await expect(community.getByRole("heading", { name: "浏览器自习室 · 启用" })).toBeVisible();
  await community.getByLabel("管理员用户名").fill("newbie");
  await community.getByLabel("调整原因").fill("处理社区事务");
  await community.getByRole("button", { name: "保存管理员调整" }).click();
  await page.getByText("确认调整", { exact: true }).click();
  await expect(community.getByRole("list")).toContainText("@newbie");
  await community.getByLabel("社区状态变更原因").fill("暂停开放");
  await community.getByRole("button", { name: "停用社区", exact: true }).click();
  await page.getByText("确认停用", { exact: true }).click();
  await expect(main.getByRole("list", { name: "平台社区列表" }).getByRole("listitem").filter({ hasText: "浏览器自习室" })).toContainText("已停用");
  await community.getByRole("button", { name: "进入社区管理" }).click();
  await expect(page.getByRole("heading", { name: "社区管理", exact: true })).toBeVisible();
  await openAdminPage(page, "社区资料");
  await expect(page.getByLabel("社区名称", { exact: true }).filter({ visible: true })).toHaveValue("浏览器自习室");
  expect(issues).toEqual([]);
});

for (const width of [375, 768, 1440]) {
  test(`platform entry respects role at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto("/");
    await login(page, "momo");
    await expect(page.getByRole("button", { name: "平台管理" })).toHaveCount(0);
    await page.goto("/#/pages/platform-admin/index");
    await expect(page.getByText("只有平台管理员可以访问")).toBeVisible();
    await expect(page.getByRole("button", { name: "用户管理" })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });
}
