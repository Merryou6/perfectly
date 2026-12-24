import { chooseDropdown } from "../dropdown.cjs";
import { expect, test } from "@playwright/test";
import { openCommunityCards } from "./admin-navigation";

for (const width of [375, 768, 1440]) {
  test(`卡片预览与发布复用数据绑定（${width}px）`, async ({ page, browser }) => {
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
    await openCommunityCards(page);
    await page.getByRole("button", { name: "数据卡", exact: true }).click();
    const editor = page.locator(".editor-card").last();
    await chooseDropdown(editor.getByRole("combobox", { name: "数据源", exact: true }), "custom-field");
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await expect(page.getByText(/cards\.\d+\.binding\.resourceId/).first()).toBeVisible();
    await chooseDropdown(editor.getByRole("combobox", { name: "数据源", exact: true }), "posts");
    await editor.getByLabel("每页条数", { exact: true }).fill("2");
    await chooseDropdown(editor.getByRole("combobox", { name: "数据卡动作", exact: true }), "join-community");
    const preview = page.getByRole("region", { name: "帖子数据" });
    await expect(preview.getByText("城市漫游记录 25")).toBeVisible();
    await preview.getByRole("button", { name: "提交加入申请" }).click();
    await expect(preview.getByText("预览已模拟提交加入申请")).toBeVisible();
    await chooseDropdown(editor.getByRole("combobox", { name: "数据卡动作", exact: true }), "filter");
    await preview.getByRole("button", { name: "下一页" }).click();
    await expect(preview.getByText("第 2 页")).toBeVisible();
    await page.getByRole("button", { name: "发布", exact: true }).click();
    await page.getByText("确认发布", { exact: true }).click();
    await expect(page.locator(".card-editor-topbar__meta")).toContainText("线上 v2");
    await page.evaluate(() => sessionStorage.removeItem("perfectly_mock_session"));
    await page.goto("/#/pages/feed/index?communityId=1");
    await page.reload();
    const online = page.getByRole("region", { name: "帖子数据" });
    await expect(online.getByText("城市漫游记录 25")).toBeVisible();
    await online.getByLabel("卡片筛选词").fill("记录 10");
    await online.getByRole("button", { name: "筛选", exact: true }).click();
    await expect(online.getByText("城市漫游记录 10", { exact: true })).toBeVisible();
    await expect(online.getByText("城市漫游记录 25", { exact: true })).toHaveCount(0);
    if (width === 375) {
      await page.evaluate(() => {
        const state = JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1") ?? "null");
        const card = state?.pages["1:home"]?.versions[0]?.schema.cards.find(({ type }: { type: string }) => type === "data");
        if (!card) throw new Error("未保存发布数据");
        window.perfectlyMock!.enqueue({
          method: "GET", path: `/communities/1/pages/home/card-data/${card.id}`, failure: "network",
        });
      });
      await online.getByLabel("卡片筛选词").fill("");
      await online.getByRole("button", { name: "筛选", exact: true }).click();
      await expect(online.getByText(/卡片数据暂不可用/)).toBeVisible();
      await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
      await online.getByRole("button", { name: "重试卡片" }).click();
      await expect(online.getByText("城市漫游记录 25")).toBeVisible();
    }
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(errors).toEqual([]);
  });
}
