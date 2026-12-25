import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

async function signIn(page: Page, username: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.locator('input[placeholder="输入登录密码"]').fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

async function signOut(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeEnabled();
}

async function enqueue(page: Page, scenario: MockScenario) {
  await page.evaluate((fault) => window.perfectlyMock!.enqueue(fault), scenario);
}

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const found: string[] = [];
  errors.set(page, found);
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Permissions policy violation: unload")) found.push(message.text());
  });
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
    found.push(route.request().url());
    return route.abort();
  });
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

for (const width of [375, 768, 1440]) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("friends and read state agree across accounts and refresh", async ({ page, browser }) => {
      console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
      await signIn(page, "demo");
      await page.getByRole("button", { name: /^个人中心，/ }).click();
      await page.getByRole("button", { name: "账号设置" }).click();
      await page.getByRole("button", { name: "好友与通知", exact: true }).click();
      await expect(page.getByText("还没有好友", { exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await page.getByLabel("查找用户").fill("momo");
      await page.getByRole("button", { name: "查找", exact: true }).click();
      await expect(page.getByRole("region", { name: "公开资料" })).toContainText("@momo");
      await page.getByRole("button", { name: "发送好友申请" }).click();
      await expect(page.getByText("待处理", { exact: true })).toBeVisible();
      await expect(page.getByText("已发送好友申请，等待对方回应")).toBeVisible();
      await expect(page.getByRole("button", { name: "发送好友申请" })).toHaveCount(0);

      await signOut(page);
      await signIn(page, "momo");
      await page.getByRole("button", { name: "通知中心，1 条未读" }).click();
      await expect(page.getByText("收到好友申请", { exact: true })).toBeVisible();
      await enqueue(page, { method: "PATCH", path: "/notifications/1/read", failure: { status: 503, message: "已读保存失败" } });
      await page.getByRole("button", { name: "标记已读" }).click();
      await expect(page.getByRole("alert")).toHaveText("已读保存失败");
      await page.getByRole("button", { name: "标记已读" }).click();
      await expect(page.getByText("0 条未读", { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByText("0 条未读", { exact: true })).toBeVisible();
      await expect(page.getByText("好友申请 · 已读", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "收到的申请" }).click();
      await page.getByRole("button", { name: "接受", exact: true }).click();
      await expect(page.getByRole("list", { name: "好友申请列表" })).toContainText("已接受");
      await page.getByRole("button", { name: "好友", exact: true }).click();
      await expect(page.getByRole("list", { name: "好友列表" })).toContainText("@demo");

      await signOut(page);
      await signIn(page, "demo");
      await page.getByRole("button", { name: "通知中心，1 条未读" }).click();
      await expect(page.getByText("好友申请已处理", { exact: true })).toBeVisible();
      await expect(page.getByText("收到好友申请", { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "打开关联对象" }).click();
      await expect(page.getByRole("region", { name: "公开资料" })).toContainText("已是好友");
      await page.getByRole("button", { name: "解除好友" }).click();
      await page.getByText("解除", { exact: true }).click();
      await expect(page.getByText("已解除", { exact: true })).toBeVisible();

      await signOut(page);
      await signIn(page, "momo");
      await page.getByRole("button", { name: "通知中心", exact: true }).click();
      await page.getByRole("button", { name: "好友", exact: true }).click();
      await expect(page.getByText("还没有好友", { exact: true })).toBeVisible();
    });
  });
}

test("inaccessible notification target is retained and explains expiry", async ({ page }) => {
  await signIn(page, "demo");
  await page.goto("/#/pages/social/index?userId=2");
  await page.getByRole("button", { name: "发送好友申请" }).click();
  await expect(page.getByText("待处理", { exact: true })).toBeVisible();
  await signOut(page);
  await signIn(page, "momo");
  await page.evaluate(() => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    state.accounts.find(({ user }: { user: { id: number } }) => user.id === 1).user.status = "DISABLED";
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.getByRole("button", { name: "通知中心，1 条未读" }).click();
  await page.getByRole("button", { name: "打开关联对象" }).click();
  await expect(page.getByText("关联内容已失效", { exact: true })).toBeVisible();
  await expect(page.getByText("收到好友申请", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "好友与通知" })).toBeVisible();
});
