import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

const widths = [375, 768, 1440];

async function fault(page: Page, scenario: MockScenario) {
  await page.waitForFunction(() => Boolean(window.perfectlyMock));
  await page.evaluate((value) => window.perfectlyMock!.enqueue(value), scenario);
}

async function signIn(page: Page, username: string, password = "demo12345") {
  await page.locator('input[placeholder="输入用户名"]').fill(username);
  await page.locator('input[placeholder="输入登录密码"]').fill(password);
  await page.locator(".auth-submit").click();
}

async function assertViewport(page: Page, width: number) {
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

const diagnostics = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const unexpected: string[] = [];
  diagnostics.set(page, unexpected);
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType()) &&
        !/\/[^/]+\.hot-update\.json$/.test(new URL(request.url()).pathname)) {
      unexpected.push(request.url());
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error" && message.text() !== "Permissions policy violation: unload is not allowed in this document.") {
      unexpected.push(message.text());
    }
  });
  page.on("pageerror", (error) => unexpected.push(error.message));
  page.on("websocket", (socket) => {
    // webpack-dev-server uses /ws for hot updates.
    if (new URL(socket.url()).pathname !== "/ws") unexpected.push(socket.url());
  });
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("模拟模式", { exact: true })).toBeVisible();
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  test.info().annotations.push({ type: "network and console", description: "Business requests and browser errors must remain empty" });
});

test.afterEach(({ page }) => expect(diagnostics.get(page)).toEqual([]));

for (const width of widths) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("public browsing, login, join, post retry and write readback", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await assertViewport(page, width);
      await expect(page.locator(".post-list").getByText("城市漫游记录 25")).toBeVisible();

      await fault(page, { method: "GET", path: "/posts", delayMs: 500, failure: { status: 503, message: "列表暂时不可用" } });
      await page.getByRole("button", { name: "加载更多" }).click();
      await expect(page.getByText("正在加载更多帖子", { exact: true })).toBeVisible();
      await expect(page.getByText("列表暂时不可用", { exact: true })).toBeVisible();
      await expect(page.locator(".post-list .post-card")).toHaveCount(20);
      await page.getByRole("button", { name: "重试" }).click();
      await expect(page.getByText("已经到底，共 25 篇帖子", { exact: true })).toBeVisible();
      await expect(page.locator(".post-list .post-card")).toHaveCount(25);

      await page.getByRole("button", { name: "路线推荐", exact: true }).click();
      await expect(page.getByText("这个分区还没有帖子", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "全部", exact: true }).click();
      await page.getByRole("button", { name: "加入社区", exact: true }).click();
      await signIn(page, "newbie", "wrong123");
      await expect(page.getByText("用户名或密码错误", { exact: true })).toBeVisible();
      await expect(page.locator('input[placeholder="输入用户名"]')).toHaveValue("newbie");
      await signIn(page, "newbie");
      await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
      await page.getByRole("button", { name: "加入社区", exact: true }).click();
      await expect(page.getByText("已加入", { exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByText("已加入", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();

      await page.locator(".compose-prompt").click();
      const title = `模拟模式发帖 ${width}`;
      const body = "首次发布失败后保留正文，重试后可以读回。";
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill(title);
      const editor = page.locator('textarea[placeholder="写下你想分享的内容、问题或见闻。"]');
      await editor.fill(body);
      await assertViewport(page, width);
      await fault(page, { method: "POST", path: "/posts", delayMs: 350, failure: "network" });
      await page.getByRole("button", { name: "发布帖子", exact: true }).click();
      await expect(page.locator(".publish-topbar button").last()).toBeDisabled();
      await expect(page.getByText("网络请求失败，请稍后重试", { exact: true })).toBeVisible();
      await expect(editor).toHaveValue(body);
      await page.getByRole("button", { name: "发布帖子", exact: true }).click();
      await expect(page.locator(".detail-title")).toHaveText(title);
      await expect(page.locator(".detail-content")).toHaveText(body);
      await assertViewport(page, width);
      await page.reload();
      await expect(page.locator(".detail-content")).toHaveText(body);
      await page.goto("/");
      const published = page.locator(".post-list").getByText(title, { exact: true });
      await expect(published).toHaveCount(1);
      await published.click();
      await page.getByRole("button", { name: "编辑帖子" }).click();
      await expect(editor).toHaveValue(body);
      await editor.fill("编辑后的正文");
      await page.getByRole("button", { name: "保存修改" }).click();
      const detail = page.locator(".taro_page_show.taro_page_stationed .detail-page");
      await expect(detail.locator(".detail-content")).toHaveText("编辑后的正文");
      await detail.getByRole("button", { name: "删除帖子" }).click();
      await page.getByText("取消", { exact: true }).click();
      await expect(detail.locator(".detail-content")).toHaveText("编辑后的正文");
      await detail.getByRole("button", { name: "删除帖子" }).click();
      await page.getByText("删除", { exact: true }).click();
      await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
      await expect(published).toHaveCount(0);
    });

    test("admin drafts, preview, publish and rollback", async ({ page }) => {
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await signIn(page, "momo");
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await expect(page.getByText("发布效果预览", { exact: true })).toBeVisible();
      await assertViewport(page, width);
      const title = `社区卡片草稿 ${width}`;
      await page.locator(".editor-field input").first().fill(title);
      await expect(page.locator(".card-editor-preview").getByText(title, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "保存草稿", exact: true }).click();
      await expect(page.getByText("草稿已保存", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await expect(page.locator(".editor-field input").first()).toHaveValue(title);
      await page.getByRole("button", { name: "发布", exact: true }).click();
      await expect(page.getByText(/线上 v2/)).toBeVisible();
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await page.getByRole("button", { name: "回滚", exact: true }).click();
      await expect(page.getByText("回滚到 v1", { exact: true })).toBeVisible();
      await page.getByText("回滚", { exact: true }).last().click();
      await expect(page.getByText(/线上 v3/)).toBeVisible();
      await expect(page.locator(".editor-field input").first()).toHaveValue("城市漫游");
    });
  });
}

test("permission scope, stale response, session invalidation and reset", async ({ page }) => {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await signIn(page, "demo");
  await expect(page.getByRole("button", { name: "退出登录" })).toBeVisible();
  await expect(page.getByRole("button", { name: "管理卡片" })).toHaveCount(0);
  await page.goto("/#/pages/card-editor/index?communityId=1");
  await expect(page.getByText("没有管理该社区的权限", { exact: true })).toBeVisible();

  await page.goto("/");
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  await fault(page, { method: "GET", path: "/posts", delayMs: 700, failure: { status: 503, message: "过期响应" } });
  await page.getByRole("button", { name: "路线推荐", exact: true }).click();
  await expect(page.getByText("正在加载帖子", { exact: true })).toBeVisible();
  await page.locator(".community-chip:visible, .community-nav button:visible").filter({ hasText: "胶片俱乐部" }).click();
  await expect(page.locator(".community-hero__title")).toHaveText("胶片俱乐部");
  await expect(page.getByRole("button", { name: "管理卡片" })).toBeVisible();
  await expect(page.getByText("第一次自己冲洗黑白胶卷", { exact: true })).toBeVisible();

  await fault(page, { method: "GET", path: "/communities/2/pages/home/draft", failure: { status: 401, message: "失效" } });
  await page.getByRole("button", { name: "管理卡片" }).click();
  await expect(page.locator(".auth-submit")).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("perfectly_mock_session"))).toBeNull();
  await page.evaluate(() => window.perfectlyMock!.reset());
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("perfectly_mock_data_v1"))).toBeNull();
  await expect(page.getByText("过期响应", { exact: true })).toHaveCount(0);
});
