import { expect, test } from "@playwright/test";
import { openAdminPage } from "./admin-navigation";

for (const width of [375, 768, 1440]) {
  test(`从社区首页浏览公告（${width}px）`, async ({ page, browser }) => {
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    await page.setViewportSize({ width, height: 812 });
    const reducedMotion = width === 375;
    await page.emulateMedia({ reducedMotion: reducedMotion ? "reduce" : "no-preference" });
    await page.goto("/#/pages/feed/index?communityId=1&pageKey=announcements");
    await page.getByRole("button", { name: "登录后加入", exact: true }).click();
    await page.getByLabel("用户名", { exact: true }).fill("demo");
    await page.getByLabel("密码", { exact: true }).fill("demo12345");
    await page.locator(".auth-submit").click();
    const home = page.getByRole("region", { name: "社区公告", exact: true });
    const latest = home.getByRole("button", { name: /本周六一起走老城河岸线/ });
    const more = home.getByRole("button", { name: "更多公告", exact: true });
    await expect(home.getByRole("listitem")).toHaveCount(3);
    await expect(home.getByRole("listitem").first()).toContainText("本周六一起走老城河岸线");
    await expect(page.getByRole("button", { name: "社区首页", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "社区公告页", exact: true })).toHaveCount(0);

    await latest.press("Enter");
    const detail = page.getByRole("dialog", { name: "公告详情" });
    await expect(detail.getByRole("heading", { name: "本周六一起走老城河岸线" })).toBeVisible();
    await expect(detail).toContainText("遇雨顺延，新的集合时间会在社区公告更新。");
    await expect(detail).toHaveCSS("transform", "none");
    if (reducedMotion) await expect(detail).toHaveCSS("transition-property", "none");
    const bounds = await detail.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(12);
    expect(bounds!.x + bounds!.width / 2).toBeCloseTo(width / 2, 0);
    await page.keyboard.press("Escape");
    await expect(detail).toBeHidden();
    await expect(latest).toBeFocused();

    await more.click();
    const list = page.getByRole("dialog", { name: "社区公告" });
    await expect(list.getByRole("listitem")).toHaveCount(5);
    const loadMore = list.getByRole("button", { name: "加载更多公告" });
    if (width === 375) {
      await page.evaluate(() => window.perfectlyMock!.enqueue({
        method: "GET", path: "/communities/1/announcements?page=2&pageSize=5", failure: "network",
      }));
      await loadMore.click();
      await expect(list.getByRole("alert")).toHaveText("更多公告加载失败");
      await expect(list.getByRole("listitem")).toHaveCount(5);
      await list.getByRole("button", { name: "重试" }).click();
    } else {
      await loadMore.click();
    }
    await expect(list.getByRole("listitem")).toHaveCount(7);
    await expect(loadMore).toHaveCount(0);
    const older = list.getByRole("button", { name: /欢迎来到城市漫游/ });
    await older.click();
    await expect(detail).toContainText("欢迎分享你走过的街巷");
    const article = detail.getByRole("article");
    await expect(article).toHaveAttribute("data-direction", "forward");
    await expect(article).toHaveCSS("animation-name", reducedMotion ? "none" : "announcement-view-in");
    const scroller = detail.locator(".announcement-dialog__body");
    await expect(scroller).toHaveCSS("overflow-x", "hidden");
    await expect(scroller).toHaveCSS("overflow-y", "auto");
    await detail.getByRole("button", { name: "全部公告" }).click();
    await expect(list.locator('[data-direction="back"]')).toHaveCSS("animation-name", reducedMotion ? "none" : "announcement-view-in");
    await expect(older).toBeFocused();
    await list.getByRole("button", { name: "关闭公告" }).click();
    await expect(more).toBeFocused();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

    await page.getByRole("button", { name: /^胶片俱乐部/ }).click();
    await expect(home).toContainText("暂无公告");
    await expect(more).toHaveCount(0);
  });
}

test("管理员预览公告，发布失败后保留草稿并可在社区首页读回", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#/pages/feed/index?communityId=1");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("momo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: "社区管理", exact: true }).click();
  await openAdminPage(page, "社区公告");

  const form = page.getByRole("form", { name: "撰写公告" });
  const title = form.getByLabel("标题", { exact: true });
  const body = form.getByLabel("正文（选填）", { exact: true });
  const publish = form.getByRole("button", { name: "发布公告", exact: true });
  await expect(publish).toBeDisabled();
  await title.fill("步行活动集合点调整");
  await body.fill("周六上午在北门集合，其他安排照旧。");
  await expect(form.getByRole("complementary", { name: "公告预览" })).toContainText("周六上午在北门集合");
  await page.evaluate(() => window.perfectlyMock!.enqueue({
    method: "POST", path: "/communities/1/announcements", failure: "network",
  }));
  await publish.click();
  await expect(form.getByRole("alert")).toContainText("网络请求失败");
  await expect(title).toHaveValue("步行活动集合点调整");
  await expect(body).toHaveValue("周六上午在北门集合，其他安排照旧。");
  await publish.click();
  await expect(form.getByRole("status")).toHaveText("公告已发布");
  const recent = page.getByRole("region", { name: "最近发布" });
  await expect(recent.getByRole("listitem")).toHaveCount(3);
  await recent.getByRole("button", { name: /步行活动集合点调整/ }).click();
  await expect(page.getByRole("dialog", { name: "公告详情" })).toContainText("周六上午在北门集合");
  await page.keyboard.press("Escape");
  await form.getByRole("button", { name: "查看社区首页" }).click();
  const home = page.getByRole("region", { name: "社区公告", exact: true });
  await expect(home.getByRole("listitem").first()).toContainText("步行活动集合点调整");
  await home.getByRole("button", { name: /步行活动集合点调整/ }).click();
  await expect(page.getByRole("dialog", { name: "公告详情" })).toContainText("周六上午在北门集合，其他安排照旧。");
});
