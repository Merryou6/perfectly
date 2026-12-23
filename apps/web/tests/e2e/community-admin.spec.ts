import { chooseDropdown, openDropdown } from "../dropdown.cjs";
import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

async function login(page: Page, username: string) {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

async function fault(page: Page, scenario: MockScenario) {
  await page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);
}

for (const width of [375, 768, 1440]) {
  test(`community settings, section rules and labels at ${width}px`, async ({ page, browser }) => {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const outbound: string[] = [];
    await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
      outbound.push(route.request().url());
      return route.abort();
    });
    page.on("pageerror", (error) => outbound.push(error.message));
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.goto("/");
    await login(page, "momo");
    await page.getByRole("button", { name: "社区管理", exact: true }).click();
    const main = page.getByRole("main").filter({ has: page.getByRole("heading", { name: "社区管理" }) });
    const community = main.getByLabel("当前社区");
    const menu = await openDropdown(community);
    await expect(menu.getByRole("option", { name: "胶片俱乐部" })).toHaveCount(0);
    await community.press("Escape");
    await main.getByLabel("社区简介").fill("管理端保存的社区简介");
    await fault(page, { method: "PATCH", path: "/management/communities/1", delayMs: 300, failure: "network" });
    await main.getByRole("button", { name: "保存社区资料" }).click();
    await expect(main.getByRole("alert")).toContainText("网络请求失败");
    await expect(main.getByLabel("社区简介")).toHaveValue("管理端保存的社区简介");
    await main.getByRole("button", { name: "保存社区资料" }).click();
    await expect(main.getByText("已保存", { exact: true })).toBeVisible();

    await main.getByRole("button", { name: "分区和规则" }).click();
    await main.getByRole("button", { name: "编辑分区 随手分享" }).click();
    await main.getByLabel("排序", { exact: true }).fill("7");
    await main.getByLabel("标题必填").check();
    await main.getByRole("button", { name: "保存分区" }).click();
    await expect(main.locator(".management-list > li").first()).toContainText("路线推荐");
    await main.getByRole("button", { name: "标签", exact: true }).click();
    await main.getByRole("button", { name: "编辑标签 步行", exact: true }).click();
    await main.getByLabel("标签名称").fill("步行记录");
    await main.getByRole("button", { name: "保存标签", exact: true }).click();
    await expect(main.getByRole("button", { name: "编辑标签 步行记录", exact: true })).toBeVisible();
    await main.getByRole("button", { name: "操作记录" }).click();
    await expect(main.getByText("保存标签 · 步行记录")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await main.getByRole("button", { name: "返回" }).click();
    await expect(page.locator(".community-hero__description")).toHaveText("管理端保存的社区简介");
    await expect(page.getByRole("button", { name: "随手分享", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "社区分区" }).getByRole("button").nth(1)).toHaveText("路线推荐");
    await page.locator(".compose-prompt").click();
    await expect(page.getByText("此分区要求填写正文。")).toBeVisible();
    expect(outbound).toEqual([]);
  });
}

test("community scope and join request actions are checked in the browser", async ({ page }) => {
  await page.goto("/");
  await login(page, "demo");
  await page.goto("/#/pages/community-admin/index?communityId=1");
  await expect(page.getByText("没有此社区的管理权限")).toBeVisible();
  await chooseDropdown(page.getByRole("combobox", { name: "当前社区", exact: true }), "2");
  await page.getByRole("button", { name: "加入申请", exact: true }).click();
  await page.getByLabel("审批说明 pending").fill("符合加入条件");
  await fault(page, { method: "POST", path: "/management/communities/2/join-requests/201/review", failure: "timeout" });
  await page.getByRole("button", { name: "提交审批" }).click();
  await expect(page.getByRole("alert")).toContainText("请求超时");
  await expect(page.getByLabel("审批说明 pending")).toHaveValue("符合加入条件");
  await page.getByRole("button", { name: "提交审批" }).click();
  await expect(page.getByText("暂无符合条件的申请")).toBeVisible();
  await page.getByRole("button", { name: "成员", exact: true }).click();
  const member = page.getByRole("listitem").filter({ hasText: "@pending" });
  await expect(member).toContainText("已批准");
  await member.getByLabel("处理原因 pending").fill("限制测试");
  await member.getByRole("button", { name: "更新成员" }).click();
  await expect(member).toContainText("已限制发帖");
  await chooseDropdown(member.getByRole("combobox", { name: "成员操作 pending", exact: true }), "REMOVE");
  await member.getByLabel("处理原因 pending").fill("移除测试");
  await member.getByRole("button", { name: "更新成员" }).click();
  await page.getByText("移除", { exact: true }).click();
  await expect(member).toContainText("已退出或移除");
});
