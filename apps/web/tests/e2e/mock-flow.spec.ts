import { chooseDropdown } from "../dropdown.cjs";
import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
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
      await page.getByRole("button", { name: "加载更多", exact: true }).click();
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

    test("admin drafts, preview, publish and rollback", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await page.getByRole("button", { name: "登录", exact: true }).click();
      await signIn(page, "momo");
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await expect(page.getByText("发布效果预览", { exact: true })).toBeVisible();
      await assertViewport(page, width);
      const title = `社区卡片草稿 ${width}`;
      const cardTitle = page.locator(".editor-card .editor-field input").first();
      await cardTitle.fill(title);
      await expect(page.locator(".card-editor-preview").getByText(title, { exact: true })).toBeVisible();
      const preview = page.locator(".card-editor-preview");
      await preview.getByRole("button", { name: "手机", exact: true }).click();
      await expect(preview.locator(".card-page")).toHaveCSS("grid-template-columns", /^[\d.]+px$/);
      await preview.getByRole("button", { name: "平板", exact: true }).click();
      await expect(preview.locator(".card-page")).toHaveCSS("grid-template-columns", /^[\d.]+px [\d.]+px$/);
      await preview.getByRole("button", { name: "桌面", exact: true }).click();
      await assertViewport(page, width);
      await preview.getByRole("button", { name: "自适应", exact: true }).click();
      await chooseDropdown(page.getByRole("combobox", { name: "卡片样式", exact: true }), "tinted");
      await page.getByLabel("选择背景图片").setInputFiles(resolve("tests/fixtures/sample-image.png"));
      await page.getByRole("button", { name: "使用此背景" }).click();
      await expect.poll(() => preview.locator("img.community-theme__background").evaluate((node: HTMLImageElement) =>
        node.naturalWidth)).toBe(160);
      const action = preview.getByRole("button", { name: "查看", exact: true });
      if (await action.count()) {
        await action.first().click();
        await expect(page.getByText(/预览动作/)).toBeVisible();
        await expect(page.getByText("社区卡片编辑器", { exact: true })).toBeVisible();
      }
      await page.getByRole("button", { name: "保存草稿", exact: true }).click();
      await expect(page.getByText("草稿已保存", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await expect(cardTitle).toHaveValue(title);
      await page.getByLabel("发布说明").fill("调整城市漫游首页");
      await fault(page, { method: "POST", path: "/communities/1/pages/home/publish", failure: { status: 503, message: "发布暂时失败" } });
      await page.getByRole("button", { name: "发布", exact: true }).click();
      await page.getByText("确认发布", { exact: true }).click();
      await expect(page.getByText("发布暂时失败", { exact: true })).toBeVisible();
      await expect(page.getByText(/线上 v1/)).toBeVisible();
      await expect(cardTitle).toHaveValue(title);
      await page.getByRole("button", { name: "发布", exact: true }).click();
      await page.getByText("确认发布", { exact: true }).click();
      await expect(page.getByText(/线上 v2/)).toBeVisible();
      await page.getByRole("button", { name: "查看 v2 差异" }).click();
      await expect(page.getByRole("region", { name: "版本差异" })).toContainText(title);
      await expect(page.getByText("调整城市漫游首页", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(page.getByText(title, { exact: true })).toBeVisible();
      await expect.poll(() => page.locator("img.community-theme__background").evaluate((node: HTMLImageElement) =>
        node.naturalWidth)).toBe(160);
      await page.getByRole("button", { name: /^街角书架/ }).click();
      await expect(page.locator(".community-hero__title")).toHaveText("街角书架");
      await expect(page.locator(".card-page")).toHaveCount(0);
      await expect(page.locator("img.community-theme__background")).toHaveCount(0);
      await page.getByRole("button", { name: /^城市漫游/ }).click();
      await page.getByRole("button", { name: "管理卡片", exact: true }).click();
      await fault(page, { method: "POST", path: "/communities/1/pages/home/rollback", failure: { status: 503, message: "回滚暂时失败" } });
      await page.getByRole("button", { name: "回滚", exact: true }).click();
      await page.getByText("回滚", { exact: true }).last().click();
      await expect(page.getByText("回滚暂时失败", { exact: true })).toBeVisible();
      await expect(page.getByText(/线上 v2/)).toBeVisible();
      await page.getByRole("button", { name: "回滚", exact: true }).click();
      await expect(page.getByText("回滚到 v1", { exact: true })).toBeVisible();
      await page.getByText("回滚", { exact: true }).last().click();
      await expect(page.getByText(/线上 v3/)).toBeVisible();
      await expect(cardTitle).toHaveValue("城市漫游");
    });

    test("register, restore, update profile and replace password session", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      const username = page.getByLabel("用户名", { exact: true });
      const password = page.getByLabel("密码", { exact: true });
      const registration = page.getByRole("button", { name: "创建账号", exact: true });
      const login = page.locator(".auth-submit");
      const profileLink = page.getByRole("button", { name: /^个人中心，/ });
      const logout = page.getByRole("button", { name: "退出登录", exact: true });
      const nickname = page.getByLabel("昵称", { exact: true });
      const avatar = page.getByLabel("头像地址", { exact: true });
      const save = page.getByRole("button", { name: "保存资料", exact: true });
      const oldPassword = page.getByLabel("原密码", { exact: true });
      const newPassword = page.getByLabel("新密码", { exact: true });
      const updatePassword = page.getByRole("button", { name: "更新密码", exact: true });
      const sessionKey = "perfectly_mock_session";
      const testPassword = "demo12345";
      const replacementPassword = "changed12345";
      const avatarUrl = "/fe02-avatar.svg";
      const displayName = `新的作者昵称 ${width}`;
      await page.route(`**${avatarUrl}`, (route) => route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="teal"/></svg>',
      }));

      await page.getByRole("button", { name: "登录", exact: true }).click();
      await page.getByRole("button", { name: "注册", exact: true }).click();
      await assertViewport(page, width);
      await expect(page.getByLabel("昵称", { exact: true })).toHaveCount(0);
      await username.fill("ab");
      await password.fill(testPassword);
      await registration.click();
      await expect(page.getByRole("alert")).toContainText("3 到 32");
      await username.fill("demo");
      await password.fill("lowercase");
      await registration.click();
      await expect(page.getByRole("alert")).toContainText("两类");
      await password.fill(testPassword);
      await expect(password).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "显示密码" }).click();
      await expect(password).toHaveAttribute("type", "text");
      await page.getByRole("button", { name: "隐藏密码" }).click();
      await expect(password).toHaveAttribute("type", "password");
      await page.getByRole("button", { name: "显示密码" }).click();
      await registration.click();
      await expect(page.getByRole("alert")).toHaveText("用户名已被占用");
      await expect(username).toHaveValue("demo");
      await expect(password).toHaveValue("");
      await expect(password).toHaveAttribute("type", "password");

      const registeredName = `fe02-${width}`;
      await username.fill(registeredName);
      await password.fill(testPassword);
      await fault(page, { method: "POST", path: "/auth/register", delayMs: 450, failure: "network" });
      await login.evaluate((button: HTMLButtonElement) => {
        button.form!.requestSubmit();
        button.form!.requestSubmit();
      });
      await expect(login).toBeDisabled();
      await expect(username).toBeDisabled();
      await expect(page.getByRole("alert")).toHaveText("网络请求失败，请稍后重试");
      await expect(username).toHaveValue(registeredName);
      await expect(profileLink).toHaveCount(0);
      await password.fill(testPassword);
      await password.press("Enter");
      await expect(profileLink).toHaveAccessibleName(`个人中心，${registeredName}`);
      await page.reload();
      await expect(profileLink).toHaveAccessibleName(`个人中心，${registeredName}`);
      await logout.click();

      await page.getByRole("button", { name: "登录", exact: true }).click();
      await signIn(page, "demo");
      await profileLink.click();
      await expect(page.getByRole("heading", { name: "个人中心" })).toBeVisible();
      await assertViewport(page, width);
      await expect(page.getByText("@demo", { exact: true })).toBeVisible();
      await expect(page.getByLabel(/角色|账号状态|用户名/)).toHaveCount(0);
      await expect(save).toBeDisabled();

      await nickname.fill(" ");
      await save.click();
      await expect(page.getByRole("alert")).toContainText("昵称长度");
      await nickname.fill(displayName);
      await avatar.fill("invalid avatar");
      await save.click();
      await expect(page.getByRole("alert")).toContainText("HTTP 或 HTTPS");
      await avatar.fill(avatarUrl);
      await fault(page, { method: "PATCH", path: "/users/me", delayMs: 450, failure: "network" });
      await save.click();
      await expect(nickname).toBeDisabled();
      await expect(updatePassword).toBeDisabled();
      await expect(page.getByRole("alert")).toHaveText("网络请求失败，请稍后重试");
      await expect(nickname).toHaveValue(displayName);
      await expect(avatar).toHaveValue(avatarUrl);
      await save.click();
      await expect(page.locator(".profile-identity strong")).toHaveText(displayName);
      await expect(page.locator(".profile-identity img")).toHaveAttribute("src", avatarUrl);
      await expect.poll(() => page.locator(".profile-identity img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(32);

      await oldPassword.fill(testPassword);
      await newPassword.fill("lowercase");
      await updatePassword.click();
      await expect(page.getByRole("alert")).toContainText("新密码需要");
      await oldPassword.fill("wrong123");
      await newPassword.fill(replacementPassword);
      await updatePassword.click();
      await expect(page.getByRole("alert")).toHaveText("原密码不正确");
      await expect(oldPassword).toHaveValue("");
      await expect(newPassword).toHaveValue("");
      const previous = await page.evaluate((key) => sessionStorage.getItem(key)!, sessionKey);
      await oldPassword.fill(testPassword);
      await newPassword.fill(replacementPassword);
      await updatePassword.click();
      await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), sessionKey)).not.toBe(previous);
      const replacement = await page.evaluate((key) => sessionStorage.getItem(key)!, sessionKey);
      expect(JSON.parse(replacement).token).not.toBe(JSON.parse(previous).token);
      expect(replacement).not.toContain(replacementPassword);
      const persistedMocks = await page.evaluate(() => sessionStorage.getItem("perfectly_mock_data_v1")!);
      expect(persistedMocks).not.toContain(testPassword);
      expect(persistedMocks).not.toContain(replacementPassword);

      await page.evaluate(([key, session]) => sessionStorage.setItem(key, session), [sessionKey, previous]);
      await page.reload();
      await expect(login).toBeVisible();
      await expect(page.getByText("登录已过期，请重新登录", { exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key), sessionKey)).toBeNull();
      await signIn(page, "demo", testPassword);
      await expect(page.getByRole("alert")).toHaveText("用户名或密码错误");
      await signIn(page, "demo", replacementPassword);
      await expect(nickname).toHaveValue(displayName);
      await expect(avatar).toHaveValue(avatarUrl);
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(profileLink).toHaveAccessibleName(`个人中心，${displayName}`);
      await expect(profileLink.locator("img")).toHaveAttribute("src", avatarUrl);
      const post = page.locator(".post-card").filter({ hasText: "城市漫游记录 25" });
      await expect(post.locator(".post-card__name")).toHaveText(displayName);
      await expect(post.locator("img")).toHaveAttribute("src", avatarUrl);
      await post.click();
      await expect(page.locator(".detail-author__name")).toHaveText(displayName);
      await expect(page.locator(".detail-author img")).toHaveAttribute("src", avatarUrl);

      await page.getByRole("button", { name: "返回", exact: true }).click();
      await profileLink.click();
      await avatar.fill("");
      await save.click();
      await expect(page.locator(".profile-identity img")).toHaveCount(0);
      await page.locator(".profile-identity").getByRole("button", { name: "退出登录" }).click();
      await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
      await page.goto("/#/pages/profile/index");
      await expect(login).toBeVisible();
      await expect(nickname).toHaveCount(0);
    });

    test("community pages, section rules, post position and membership exit", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      const directory = page.getByRole("navigation", { name: "社区列表" });
      const title = page.locator(".community-hero__title");
      const community = (name: string) => directory.getByRole("button", { name: new RegExp(`^${name}`) });
      const posts = page.locator(".post-list .post-card");
      const firstPage = directory.locator(".community-nav__item");
      const sections = page.getByRole("navigation", { name: "社区分区" });
      await assertViewport(page, width);
      await expect(firstPage).toHaveCount(4);
      await expect(directory.getByText("记录步行经过的街巷。", { exact: true })).toBeVisible();
      await fault(page, {
        method: "GET", path: "/communities?page=2&pageSize=4", delayMs: 450,
        failure: { status: 503, message: "社区下一页暂时不可用" },
      });
      await directory.getByRole("button", { name: "加载更多社区" }).click();
      await expect(directory.getByRole("status")).toHaveText("加载社区列表");
      await expect(directory.getByRole("alert")).toContainText("社区下一页暂时不可用");
      await expect(firstPage).toHaveCount(4);
      await directory.getByRole("button", { name: "重试社区列表" }).click();
      await expect(firstPage).toHaveCount(6);
      await expect(directory.getByText("共 6 个社区")).toBeVisible();
      await expect(directory.getByRole("button", { name: "加载更多社区" })).toHaveCount(0);
      await expect(community("旧站档案")).toHaveCount(0);

      await community("桌面植物").click();
      await expect(title).toHaveText("桌面植物");
      await expect(page.getByText("这个社区还没有帖子")).toBeVisible();
      await community("城市漫游").click();
      await sections.getByRole("button", { name: "路线推荐" }).click();
      await expect(page.getByRole("heading", { name: "城市漫游 / 路线推荐" })).toBeVisible();
      await expect(page.getByText("写明起点、终点和大致步行时间。", { exact: true })).toBeVisible();
      await expect(page.getByText("这个分区还没有帖子")).toBeVisible();
      await sections.getByRole("button", { name: "全部", exact: true }).click();
      await expect(posts).toHaveCount(20);
      await page.getByRole("button", { name: "加载更多", exact: true }).click();
      await expect(posts).toHaveCount(25);
      const lastPost = posts.last();
      const scrollTop = () => page.locator(".feed-shell").evaluate((shell) => shell.closest(".taro_page")!.scrollTop);
      await lastPost.scrollIntoViewIfNeeded();
      const before = await scrollTop();
      expect(before).toBeGreaterThan(200);
      await lastPost.click();
      await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 1");
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(title).toHaveText("城市漫游");
      await expect(sections.getByRole("button", { name: "全部", exact: true })).toHaveAttribute("aria-current", "true");
      await expect(posts).toHaveCount(25);
      await expect(firstPage).toHaveCount(6);
      await expect.poll(scrollTop).toBeGreaterThan(before - 80);

      await page.getByRole("button", { name: "加入社区", exact: true }).click();
      await signIn(page, "newbie");
      await expect(page.getByRole("button", { name: "加入社区", exact: true })).toBeVisible();
      await expect(page.locator(".compose-prompt")).toHaveText("加入社区后即可发布帖子");
      await expect(posts).toHaveCount(25);
      await page.getByRole("button", { name: "加入社区", exact: true }).click();
      const leave = page.getByRole("button", { name: "退出社区", exact: true });
      await expect(leave).toBeVisible();
      await leave.click();
      await page.getByText("取消", { exact: true }).click();
      await expect(leave).toBeEnabled();
      await fault(page, { method: "POST", path: "/communities/1/leave", delayMs: 400, failure: "network" });
      await leave.click();
      await page.getByText("退出", { exact: true }).click();
      await expect(page.getByRole("button", { name: "正在退出" })).toBeDisabled();
      await expect(page.getByRole("alert")).toContainText("网络请求失败");
      await expect(page.getByText("已加入", { exact: true })).toBeVisible();
      await leave.click();
      await page.getByText("退出", { exact: true }).click();
      await expect(page.getByText("已退出", { exact: true })).toBeVisible();
      await expect(page.locator(".compose-prompt")).toHaveText("加入社区后即可发布帖子");
      await expect(posts).toHaveCount(25);
      await page.reload();
      await expect(page.getByText("已退出", { exact: true })).toBeVisible();
      await expect(posts).toHaveCount(20);
      await assertViewport(page, width);
    });
  });
}

test("published card and theme failures leave the community usable", async ({ page }) => {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await signIn(page, "momo");
  await page.getByRole("button", { name: "管理卡片", exact: true }).click();
  await page.getByRole("button", { name: "恢复默认主题" }).click();
  await page.getByLabel("显示此卡片").last().uncheck();
  await page.getByRole("button", { name: "发布", exact: true }).click();
  await page.getByText("确认发布", { exact: true }).click();
  await expect(page.getByText(/线上 v2/)).toBeVisible();
  await page.evaluate(() => {
    const key = "perfectly_mock_data_v1";
    const data = JSON.parse(sessionStorage.getItem(key)!);
    const { schema } = data.pages["1:home"].versions[0];
    schema.theme.backgroundFileId = 999_999;
    schema.cards[1].type = "unknown";
    sessionStorage.setItem(key, JSON.stringify(data));
  });
  await page.goto("/");
  await expect(page.getByText("此卡片暂不可用")).toBeVisible();
  await expect(page.locator(".card-page").getByText("城市漫游", { exact: true })).toBeVisible();
  await expect(page.locator(".page-card__action")).toHaveCount(0);
  await expect(page.locator("img.community-theme__background")).toHaveCount(0);
  await expect(page.locator(".post-list")).toBeVisible();
  await expect(page.locator(".compose-prompt")).toHaveText("发布帖子");
});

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

test("mock browsing and login work without secure-context crypto methods", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "randomUUID", { value: undefined });
    Object.defineProperty(crypto, "subtle", { value: undefined });
  });
  await page.reload();
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  await expect(page.locator(".post-list .post-card").first()).toBeVisible();

  await page.getByRole("button", { name: "登录", exact: true }).click();
  await signIn(page, "demo");
  const profile = page.getByRole("button", { name: "个人中心，林晚" });
  await expect(profile).toBeVisible();
  await page.reload();
  await expect(profile).toBeVisible();
});

test("protected routes restore after a retry and only return to registered pages", async ({ page }) => {
  const profile = "/#/pages/profile/index";
  const login = page.locator(".auth-submit");
  await page.goto("/#/pages/publish/index?communityId=2&sectionId=3");
  await expect(login).toBeVisible();
  await expect(page).toHaveURL(/returnTo=/);
  await fault(page, { method: "POST", path: "/auth/login", failure: { status: 429, message: "slow down" } });
  await signIn(page, "demo");
  await expect(page.getByRole("alert")).toHaveText("操作过于频繁，请稍后重试");
  await signIn(page, "disabled");
  await expect(page.getByRole("alert")).toHaveText("账号当前不可用");
  await signIn(page, "demo");
  await expect(page.locator(".publish-topbar")).toBeVisible();
  await expect(page).toHaveURL(/\/pages\/publish\/index\?communityId=2&sectionId=3$/);
  await expect(page.locator(".publish-selects")).toContainText("冲洗交流");

  await page.goto(profile);
  const legacyStorage = await page.evaluate(() => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const active = state.accounts.find((account: { user: { username: string } }) => account.user.username === "demo");
    active.password = "demo12345";
    delete active.passwordHash;
    sessionStorage.setItem(key, JSON.stringify(state));
    return sessionStorage.getItem("perfectly_mock_session");
  });
  await page.reload();
  await expect(page.getByLabel("昵称")).toHaveValue("林晚");
  expect(await page.evaluate(() => sessionStorage.getItem("perfectly_mock_data_v1"))).not.toContain("demo12345");
  expect(await page.evaluate(() => sessionStorage.getItem("perfectly_mock_session"))).toBe(legacyStorage);

  await page.addInitScript(() => {
    if (!sessionStorage.getItem("fe02_restore_fault")) return;
    sessionStorage.removeItem("fe02_restore_fault");
    let mock: NonNullable<Window["perfectlyMock"]>;
    Object.defineProperty(window, "perfectlyMock", {
      configurable: true,
      get: () => mock,
      set(value: NonNullable<Window["perfectlyMock"]>) {
        mock = value;
        void value.enqueue({ method: "POST", path: "/auth/refresh", delayMs: 550, failure: "network" });
      },
    });
  });
  await page.evaluate(() => sessionStorage.setItem("fe02_restore_fault", "1"));
  await page.reload();
  await expect(page.getByText("正在恢复登录状态")).toBeVisible();
  await expect(page.getByLabel("昵称")).toHaveCount(0);
  await expect(page.getByText("暂时无法恢复登录状态")).toBeVisible();
  await expect(login).toHaveCount(0);
  await page.getByRole("button", { name: "重试" }).click();
  await expect(page.getByLabel("昵称")).toHaveValue("林晚");
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
  await page.goto("/#/pages/login/index?returnTo=https%3A%2F%2Fexample.invalid");
  await signIn(page, "demo");
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
});

test("membership badges, independent switches and delayed actions stay in their community", async ({ page }) => {
  const directory = page.getByRole("navigation", { name: "社区列表" });
  const title = page.locator(".community-hero__title");
  const pick = (name: string) => directory.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  const selectAccount = async (name: string) => {
    await page.getByRole("button", { name: "退出登录", exact: true }).click();
    await page.getByRole("button", { name: "登录", exact: true }).click();
    await signIn(page, name);
    await expect(page.locator(".community-membership-group")).toBeVisible();
  };
  await pick("胶片俱乐部");
  await expect(page.getByText("第一次自己冲洗黑白胶卷", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "申请加入", exact: true }).click();
  await signIn(page, "pending");
  await expect(page.getByText("审核中", { exact: true })).toBeVisible();
  await selectAccount("rejected");
  await expect(page.getByText("申请未通过", { exact: true })).toBeVisible();
  await selectAccount("removed");
  await expect(page.getByText("已被移除", { exact: true })).toBeVisible();
  await selectAccount("left");
  await expect(page.getByText("已退出", { exact: true })).toBeVisible();
  await selectAccount("demo");
  await expect(page.getByText("请先移交社区管理职责再退出。", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "退出社区", exact: true })).toHaveCount(0);
  await selectAccount("newbie");

  await pick("街角书架");
  await expect(page.getByText("加入需审核", { exact: true })).toBeVisible();
  await expect(page.getByText("登录后可发帖", { exact: true })).toBeVisible();
  await fault(page, { method: "POST", path: "/communities/3/join", delayMs: 800 });
  await page.getByRole("button", { name: "申请加入", exact: true }).click();
  await expect(page.getByRole("button", { name: "正在提交" })).toBeDisabled();
  await pick("城市漫游");
  await expect(title).toHaveText("城市漫游");
  await expect(page.getByRole("button", { name: "加入社区", exact: true })).toBeVisible();
  await page.waitForFunction(() => {
    const state = sessionStorage.getItem("perfectly_mock_data_v1");
    return state && JSON.parse(state).viewers["3:4"]?.joinRequest.status === "PENDING";
  });
  await expect(page.getByText("审核中", { exact: true })).toHaveCount(0);
  await pick("街角书架");
  await expect(page.getByText("审核中", { exact: true })).toBeVisible();
  await page.locator(".compose-prompt").click();
  await expect(page.locator(".publish-selects")).toContainText("读书笔记");
  await page.locator('textarea[placeholder="写下你想分享的内容、问题或见闻。"]').fill("审核期间仍可在这里发帖。");
  await page.getByRole("button", { name: "发布帖子", exact: true }).click();
  await expect(page.locator(".detail-content")).toHaveText("审核期间仍可在这里发帖。");
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await expect(title).toHaveText("街角书架");
  await expect(page.getByText("审核中", { exact: true })).toBeVisible();
});

test("unavailable locations offer a return and archived posts are available by direct link", async ({ page }) => {
  for (const id of [7, 999]) {
    await page.goto(`/#/pages/feed/index?communityId=${id}`);
    await expect(page.getByText("社区不存在或已停用", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "返回社区广场" }).click();
    await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
  }
  for (const id of [50, 999]) {
    await page.goto(`/#/pages/feed/index?communityId=1&sectionId=${id}`);
    await expect(page.getByText("分区不存在或已停用", { exact: true })).toBeVisible();
    await expect(page.locator(".compose-prompt")).toHaveCount(0);
    await page.getByRole("button", { name: "返回社区主页" }).click();
    await expect(page.locator(".post-list .post-card")).toHaveCount(20);
  }
  await page.goto("/#/pages/post-detail/index?id=50");
  await expect(page.locator(".detail-title")).toHaveText("归档前的旧城记录");
  await expect(page.getByText("旧城档案（已归档）", { exact: true })).toBeVisible();
  for (const id of [51, 52, 53, 99]) {
    await page.goto(`/#/pages/post-detail/index?id=${id}`);
    await expect(page.getByText("帖子不可访问", { exact: true })).toBeVisible();
    await expect(page.locator(".detail-content")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "返回浏览" }).click();
  await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
});
