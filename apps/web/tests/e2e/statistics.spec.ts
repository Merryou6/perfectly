import { openAdminPage } from "./admin-navigation";
import { chooseDropdown } from "../dropdown.cjs";
import { chooseDate } from "../date-picker.cjs";
import { expect, test } from "@playwright/test";

for (const width of [375, 768, 1440]) {
  test(`statistics agree across scope, dates and views at ${width}px`, async ({ page, browser }) => {
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    const platform = width !== 768;
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => { if (new URL(req.url()).pathname.startsWith("/api/")) errors.push(req.url()); });
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill(platform ? "admin" : "momo");
    await page.getByLabel("密码", { exact: true }).fill("demo12345");
    await page.locator(".auth-submit").click();
    await page.getByRole("button", { name: platform ? "平台管理" : "社区管理", exact: true }).click();
    if (platform) await page.getByRole("button", { name: "使用统计", exact: true }).click();
    else await openAdminPage(page, "社区统计");
    const report = page.getByRole("region", { name: "统计结果" });
    await expect(report).toContainText("模拟数据");
    const details = report.getByRole("table", { name: "每日明细" });
    if (platform) {
      await expect(details.getByRole("row", { name: /^2026-12-01/ })).toContainText("12,000");
      if (width === 1440) {
        await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/admin/statistics", delayMs: 600,
          failure: { status: 503, message: "旧范围的错误" } }));
        await chooseDropdown(page.getByRole("combobox", { name: "统计范围", exact: true }), "2");
        await expect(page.getByText("正在加载", { exact: true })).toBeVisible();
      }
      await chooseDropdown(page.getByRole("combobox", { name: "统计范围", exact: true }), "1");
    } else {
      await expect(page.getByLabel("统计范围")).toHaveCount(0);
    }
    await expect(report.getByRole("heading", { name: "城市漫游使用统计" })).toBeVisible();
    await expect(report.getByRole("table", { name: "分区内容与互动" }).getByRole("row", { name: /随手分享/ })).toContainText("13");
    const trend = report.getByRole("figure", { name: "发帖量每日趋势" });
    await expect(trend.locator(".statistics-point").nth(1)).toHaveText("12-020");
    await expect(trend.locator(".statistics-point").nth(2)).toHaveText("12-03缺失");
    await chooseDropdown(page.getByRole("combobox", { name: "概览日期", exact: true }), "2026-12-03");
    await expect(report.locator("dd", { hasText: "缺失" })).toHaveCount(4);
    await chooseDropdown(page.getByRole("combobox", { name: "趋势指标", exact: true }), "activeUsers");
    await expect(report.getByRole("figure", { name: "活跃用户每日趋势" }).locator(".statistics-point").last()).toHaveText("12-057");
    await chooseDate(page, "起始日期", "2026-12-04");
    await chooseDate(page, "截止日期", "2026-12-04");
    await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/admin/statistics",
      failure: { status: 503, message: "日统计暂不可用" } }));
    await page.getByRole("button", { name: "查询统计" }).click();
    await expect(page.getByText("日统计暂不可用")).toBeVisible();
    await expect(report).toHaveCount(0);
    await page.getByRole("button", { name: /重试/ }).click();
    await expect(details.getByRole("row")).toHaveCount(2);
    await expect(report.locator("dd").last()).toHaveText("8 篇");
    await expect(trend.locator(".statistics-point")).toHaveText("12-048");
    await expect(details.getByRole("row").last().getByRole("cell").last()).toHaveText("8");
    await chooseDate(page, "起始日期", "2026-12-03");
    await chooseDate(page, "截止日期", "2026-12-03");
    await page.getByRole("button", { name: "查询统计" }).click();
    await expect(report.getByText("所选范围暂无统计快照")).toBeVisible();
    await expect(page.getByText("旧范围的错误")).toHaveCount(0);
    await expect(report.locator("dd")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}
