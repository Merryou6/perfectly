import { expect, test } from "@playwright/test";

for (const width of [375, 768, 1440]) {
  test.describe(`跨页与确认操作 ${width}px`, () => {
    test.use({
      viewport: { width, height: width === 375 ? 812 : width === 768 ? 1024 : 900 },
      hasTouch: width < 1000,
      isMobile: width < 1000,
      reducedMotion: width === 768 ? "reduce" : "no-preference",
    });

    test("移动切页不撑宽布局，确认退出可用键盘或遮罩取消并恢复焦点", async ({ page }) => {
      await page.goto("/");
      const button = (name: string) => page.getByRole("button", { name, exact: true });
      await button("登录").click();
      await page.locator(".auth-submit").waitFor();
      await page.locator(".taro_page_stationed .auth-submit").waitFor();
      expect(await page.evaluate(() => [innerWidth, document.documentElement.scrollWidth])).toEqual([width, width]);
      await page.getByLabel("用户名", { exact: true }).fill("demo");
      await page.getByLabel("密码", { exact: true }).fill("demo12345");
      await page.locator(".auth-submit").click();
      const leave = button("退出社区");
      await leave.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "退出社区" });
      await expect(dialog).toContainText("城市漫游");
      await expect(button("取消")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(button("退出")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(leave).toBeFocused();
      await leave.click();
      await expect(dialog).toBeVisible();
      if (width < 1000) await page.touchscreen.tap(5, 5);
      else await page.mouse.click(5, 5);
      await expect(dialog).toHaveCount(0);
      await expect(leave).toBeEnabled();
      await expect(page.locator(".community-membership")).toHaveText("已加入");
    });

    test("旧装修书签跳转失败后，重试仍打开原社区的装修", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await page.getByLabel("用户名", { exact: true }).fill("momo");
      await page.getByLabel("密码", { exact: true }).fill("demo12345");
      await page.locator(".auth-submit").click();
      await page.getByRole("button", { name: "社区管理", exact: true }).waitFor();
      await page.evaluate(() => {
        const replace = history.replaceState;
        history.replaceState = function (data, title, url) {
          if (String(url).includes("/pages/community-admin/")) {
            history.replaceState = replace;
            throw new Error("Simulated history write failure");
          }
          replace.call(this, data, title, url);
        };
      });
      await page.goto("/#/pages/card-editor/index?communityId=1");
      await expect(page.getByText("无法打开社区装修")).toBeVisible();
      await page.getByRole("button", { name: "重试", exact: true }).click();
      await expect(page.locator("dialog.dc-editor")).toBeVisible();
      await expect(page).toHaveURL(/community-admin.*communityId=1/);
    });
  });
}
