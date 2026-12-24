import { expect, test } from "@playwright/test";
import { openAdminPage, openCommunityCards } from "./admin-navigation";

for (const width of [375, 768, 1440]) {
  test(`自然语言草稿、预览与发布（${width}px）`, async ({ page, browser }) => {
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => {
      if (/^\/(api|communities)\//.test(new URL(request.url()).pathname)) errors.push(request.url());
    });
    await page.goto("/");
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill("momo");
    await page.getByLabel("密码", { exact: true }).fill("demo12345");
    await page.locator(".auth-submit").click();
    await expect(page.getByRole("button", { name: "社区管理", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "管理卡片", exact: true })).toHaveCount(0);
    await openCommunityCards(page);
    await expect(page).toHaveURL(new RegExp("/pages/community-admin/index[?].*tab=cards"));
    await expect(page.getByRole("combobox", { name: "目标页面" })).toHaveCount(0);
    const panel = page.getByRole("region", { name: "自然语言生成卡片" });
    const prompt = panel.getByLabel("页面需求");
    const generate = panel.getByRole("button", { name: "生成草稿", exact: true });
    const candidate = panel.getByRole("region", { name: "生成草稿", exact: true });
    const meta = page.locator(".card-editor-topbar__meta");
    if (width === 375) {
      await prompt.fill("使用跨社区私有字段");
      await generate.click();
      await expect(panel.getByRole("alert")).toContainText("暂不支持");
      await page.evaluate(() => window.perfectlyMock!.enqueue({
        method: "POST", path: "/communities/1/pages/home/drafts", failure: "timeout",
      }));
      await prompt.fill("改成蓝色");
      await generate.click();
      await expect(panel.getByRole("alert")).toContainText("请求超时");
      await page.evaluate(() => window.perfectlyMock!.enqueue({
        method: "POST", path: "/communities/1/pages/home/drafts", invalidCardGeneration: true,
      }));
      await generate.click();
      await expect(candidate.getByRole("alert")).toContainText("cards.0.type");
      await expect(candidate.getByRole("button", { name: "接受草稿" })).toBeDisabled();
      await candidate.getByRole("button", { name: "放弃草稿" }).click();
      await expect(candidate).toHaveCount(0);
      await page.evaluate(() => window.perfectlyMock!.enqueue({
        method: "POST", path: "/communities/1/pages/home/drafts", delayMs: 1200,
      }));
      await generate.click();
      await expect(panel.getByRole("button", { name: "正在生成" })).toBeVisible();
      await page.locator(".editor-card .editor-field input").first().fill("手工编辑标题");
      await expect(generate).toBeEnabled();
      await expect(candidate).toHaveCount(0);
      await expect(page.locator(".card-editor-preview").getByText("手工编辑标题", { exact: true })).toBeVisible();
    }
    await prompt.fill("改成单列，加入最新帖子");
    await generate.click();
    await expect(page.getByText("生成草稿预览", { exact: true })).toBeVisible();
    await expect(candidate.locator(".editor-card-audit > p").first()).toContainText("页面布局");
    await expect(page.getByRole("button", { name: "发布", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: width === 375 ? "手机" : width === 768 ? "平板" : "桌面", exact: true }).click();
    await expect(page.locator(".card-preview-frame .card-page--stack")).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await prompt.fill("主题改成海岸蓝");
    await panel.getByRole("button", { name: "继续生成" }).click();
    await expect(page.locator(".card-preview-frame .card-page--ocean")).toBeVisible();
    await expect(page.getByRole("region", { name: "最新帖子" })).toBeVisible();
    await candidate.getByRole("button", { name: "接受草稿" }).click();
    await expect(meta).toContainText("线上 v1");
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByText("确认发布", { exact: true }).click();
    await expect(meta).toContainText("线上 v2");
    await page.getByRole("button", { name: "查看 v2 差异" }).click();
    const version = page.getByRole("region", { name: "版本差异" });
    await version.getByText("生成需求与变更", { exact: true }).click();
    await expect(version.getByText("主题改成海岸蓝", { exact: true })).toBeVisible();
    if (width === 375) {
      await page.getByRole("button", { name: "回滚", exact: true }).click();
      await page.getByText("回滚", { exact: true }).last().click();
      await expect(meta).toContainText("线上 v3");
      await expect(page.getByRole("region", { name: "最新帖子" })).toHaveCount(0);
    }
    if (width === 1440) {
      await page.getByRole("button", { name: "返回社区", exact: true }).click();
      await expect(page.getByRole("button", { name: "社区公告页", exact: true })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "社区公告" })).toBeVisible();
      await expect(page.getByRole("region", { name: "最新帖子" })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("离开社区卡片前确认放弃，旧编辑链接进入同一个主面板", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("momo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await openCommunityCards(page);
  const title = page.locator(".editor-card .editor-field input").first();
  await title.fill("未保存的页面标题");
  await openAdminPage(page, "社区资料");
  await expect(page.getByText("放弃未保存的更改？", { exact: true })).toBeVisible();
  await page.getByText("继续编辑", { exact: true }).click();
  await expect(title).toHaveValue("未保存的页面标题");
  await openAdminPage(page, "社区资料");
  await page.getByText("放弃更改", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "社区资料", exact: true })).toBeVisible();
  await page.goto("/#/pages/card-editor/index?communityId=1&pageKey=announcements");
  await expect(page).toHaveURL(new RegExp("/pages/community-admin/index[?].*tab=cards"));
  await expect(title).toHaveValue("城市漫游");
  await expect(page.getByRole("combobox", { name: "目标页面" })).toHaveCount(0);
});
