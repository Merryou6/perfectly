import { chooseDropdown } from "../dropdown.cjs";
import { chooseDate } from "../date-picker.cjs";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import type { MockScenario } from "../../src/mocks/transport";

const publishedTitle = "FE-05 发布与编辑";
const image = path.resolve(__dirname, "../fixtures/sample-image.png");

async function fault(page: Page, scenario: MockScenario) {
  await page.evaluate((value) => window.perfectlyMock!.enqueue(value), scenario);
}

async function signIn(page: Page, username = "demo") {
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

async function assertViewport(page: Page, width: number) {
  expect(await page.evaluate(() => window.innerWidth)).toBe(width);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

const diagnostics = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const issues: string[] = [];
  diagnostics.set(page, issues);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/") || url.port === "3000" ||
        (["fetch", "xhr"].includes(request.resourceType()) && !url.pathname.endsWith(".hot-update.json"))) issues.push(request.url());
  });
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("unload is not allowed")) issues.push(message.text());
  });
  page.on("pageerror", (error) => issues.push(error.message));
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByText("模拟模式", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
});
test.afterEach(({ page }) => expect(diagnostics.get(page)).toEqual([]));

for (const width of [375, 768, 1440]) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("member search filters, page retry, clear and stale results", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await page.getByRole("button", { name: "检索帖子" }).click();
      await expect(page.getByText("没有符合条件的帖子", { exact: true })).toBeVisible();
      await page.goto("/");
      await signIn(page);
      await page.getByRole("button", { name: "检索帖子" }).click();
      const results = page.getByRole("region", { name: "检索结果" });
      const form = page.locator(".post-search-form");
      const cards = results.locator(".post-card");
      await expect(cards).toHaveCount(20);
      await assertViewport(page, width);
      await expect(form.getByRole("searchbox")).toHaveCSS("font-size", "15px");
      const search = form.getByRole("button", { name: "搜索" });
      await fault(page, {
        method: "GET", path: "/posts?page=2&pageSize=20", delayMs: 200,
        failure: { status: 503, message: "暂时无法加载检索下一页" },
      });
      await results.getByRole("button", { name: "加载更多" }).click();
      await expect(results.getByRole("alert")).toContainText("暂时无法加载检索下一页");
      await expect(cards).toHaveCount(20);
      await results.getByRole("button", { name: "重试" }).click();
      await expect(cards).toHaveCount(26);
      const last = cards.last();
      await last.scrollIntoViewIfNeeded();
      const scrollTop = () => results.evaluate((node) => node.closest(".taro_page")!.scrollTop);
      const top = await scrollTop();
      await last.getByRole("button", { name: "阅读全文" }).click();
      await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 1");
      await fault(page, { method: "GET", path: "/posts?page=2&pageSize=20", delayMs: 700, failure: "network" });
      await page.locator(".detail-page").getByRole("button", { name: "返回" }).click();
      await expect(results.getByText("正在加载帖子")).toBeVisible();
      await expect(cards).toHaveCount(0);
      await expect(results.getByRole("alert")).toContainText("网络请求失败");
      await results.getByRole("button", { name: "重试" }).click();
      await expect(cards).toHaveCount(26);
      await expect(last).toContainText("城市漫游记录 1");
      await expect.poll(scrollTop).toBeCloseTo(top, 0);

      await chooseDropdown(form.getByRole("combobox", { name: "社区", exact: true }), "1");
      await chooseDropdown(form.getByRole("combobox", { name: "分区", exact: true }), "1");
      await form.getByRole("button", { name: "街巷", exact: true }).click();
      const walkingTag = form.getByRole("button", { name: "步行", exact: true });
      const unselectedBackground = await walkingTag.evaluate((tag) => getComputedStyle(tag).backgroundColor);
      await walkingTag.click();
      await expect(walkingTag).toHaveAttribute("aria-pressed", "true");
      await expect(walkingTag).not.toHaveCSS("background-color", unselectedBackground);
      await chooseDate(page, "开始日期", "2026-11-24");
      await chooseDate(page, "截止日期", "2026-11-23");
      await search.click();
      await expect(form.getByRole("alert")).toHaveText("截止日期不能早于起始日期");
      await chooseDate(page, "截止日期", "2026-11-24");
      const keyword = form.getByRole("searchbox", { name: "关键词" });
      await keyword.fill("旧街");
      await search.click();
      await expect(cards).toHaveCount(12);
      await expect(results.getByText("城市漫游记录 25", { exact: true })).toBeVisible();
      await expect(results.getByText("城市漫游记录 24", { exact: true })).toHaveCount(0);

      const oldResponseDelay = 1000;
      await fault(page, { method: "GET", path: "/posts", delayMs: oldResponseDelay, failure: { status: 503, message: "过期检索失败" } });
      const oldResponseDeadline = Date.now() + oldResponseDelay;
      await keyword.fill("旧请求");
      await search.click();
      await expect(results.getByText("正在加载帖子")).toBeVisible();
      await form.getByRole("button", { name: "清空筛选" }).click();
      await expect(cards).toHaveCount(20);
      await expect(keyword).toHaveValue("");
      await keyword.fill("不存在的内容");
      await search.click();
      await expect(results.getByText("没有符合条件的帖子")).toBeVisible();
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, oldResponseDeadline - Date.now()) + 250));
      await expect(results.getByText("没有符合条件的帖子")).toBeVisible();
      await expect(results.getByText("过期检索失败")).toHaveCount(0);
      await assertViewport(page, width);
    });

    test("publish shows special errors in view and protects changed drafts only", async ({ page }) => {
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const close = page.locator(".publish-topbar__close");
      const body = page.getByRole("textbox", { name: "正文", exact: true });
      await body.fill("试写");
      await body.clear();
      await close.click();
      await expect(page.locator(".compose-prompt")).toBeVisible();
      await page.locator(".compose-prompt").click();
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("沿河散步");
      await body.fill("先选好路线再出发");
      await chooseDropdown(page.getByRole("combobox", { name: "帖子类型" }), { label: "投票" });
      await page.locator(".publish-topbar__submit").click();
      const alert = page.locator(".publish-error");
      await expect(alert).toHaveText("请填写主题");
      await expect(alert).toBeInViewport({ ratio: 1 });
      await page.evaluate(() => history.back());
      const dialog = page.getByRole("dialog", { name: "放弃未保存的帖子？" });
      await expect(dialog.getByRole("button", { name: "继续编辑" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(body).toHaveValue("先选好路线再出发");
      await close.click();
      await dialog.getByRole("button", { name: "放弃更改" }).click();
      await expect(page.locator(".compose-prompt")).toBeVisible();
    });

    test("without Navigation API, draft guards reuse history entries and release after save", async ({ page }) => {
      await page.addInitScript(() => { Object.defineProperty(window, "navigation", { value: undefined, configurable: true }); });
      await page.reload();
      await signIn(page);
      const home = page.locator(".compose-prompt");
      const dialog = page.getByRole("dialog");
      const entry = () => page.evaluate(() => [location.href, history.length, history.state.idx, history.state.key]);
      const back = () => page.evaluate(() => history.back());
      const keepDraft = async (label: string, text: string) => {
        const field = page.getByLabel(label, { exact: true });
        await field.fill(text);
        const current = await entry();
        await back();
        await dialog.getByRole("button", { name: "继续编辑" }).click();
        await expect(dialog).toHaveCount(0);
        await expect(field).toHaveValue(text);
        expect(await entry()).toEqual(current);
      };
      await home.click();
      await keepDraft("正文", "沿着河边散步");
      await back();
      await dialog.getByRole("button", { name: "放弃更改" }).click();
      await expect(home).toBeVisible();
      await home.click();
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("周五的散步路线");
      await keepDraft("正文", "从旧车站出发");
      await page.locator(".publish-topbar__submit").click();
      await expect(page.locator(".detail-title")).toHaveText("周五的散步路线");
      const comments = page.getByRole("region", { name: "帖子评论" });
      await comments.getByRole("button", { name: "写评论" }).click();
      await keepDraft("发表评论", "傍晚见");
      await comments.getByRole("button", { name: "发布评论", exact: true }).click();
      await expect(comments.getByText("傍晚见", { exact: true })).toBeVisible();
      await back();
      await expect(home).toBeVisible();
      await expect(dialog).toHaveCount(0);
    });

    test("publish body scrolls without changing height", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const body = page.getByRole("textbox", { name: "正文", exact: true });
      await expect(body).toBeEditable();
      const readHeight = () => body.evaluate((element) => element.getBoundingClientRect().height);
      const initialHeight = await readHeight();

      for (const character of "abcde") {
        await body.press(character);
        expect(await readHeight()).toBe(initialHeight);
      }
      await expect(body).toHaveValue("abcde");

      await body.fill("一段需要自动换行的正文".repeat(100));
      expect(await readHeight()).toBe(initialHeight);
      await body.press("Control+End");
      await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

      await body.clear();
      expect(await readHeight()).toBe(initialHeight);
    });

    test("publish tags, edit readback and delete confirmation", async ({ page }) => {
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const composer = page.locator(".publish-page");
      const title = composer.locator('input[placeholder="给帖子一个清楚的标题"]');
      const body = composer.locator("textarea");
      const publish = composer.getByRole("button", { name: "发布帖子", exact: true });
      await expect(composer.getByRole("region", { name: "发帖规则" })).toContainText("仅社区成员可发帖");
      await expect(composer.getByRole("button", { name: /旧城/ })).toHaveCount(0);
      await title.fill(publishedTitle);
      await publish.click();
      await expect(composer.getByRole("alert")).toContainText("请填写正文或添加至少一个已就绪的附件");
      await body.fill("<b>纯文本</b>\n第二行");
      const tag = (name: string) => composer.getByRole("button", { name, exact: true });
      for (const name of ["步行", "街巷", "建筑", "交通", "摄影"]) await tag(name).click();
      await expect(tag("一日游")).toBeDisabled();
      await tag("摄影").click();
      await expect(tag("一日游")).toBeEnabled();
      await assertViewport(page, width);

      await fault(page, { method: "POST", path: "/posts", delayMs: 350, failure: { status: 422, message: "分区规则拒绝了本次提交" } });
      await publish.click();
      await expect(composer.getByRole("alert")).toHaveText("分区规则拒绝了本次提交");
      await expect(title).toHaveValue(publishedTitle);
      await expect(body).toHaveValue("<b>纯文本</b>\n第二行");
      await expect(tag("街巷")).toHaveAttribute("aria-pressed", "true");
      await publish.click();
      const detail = page.locator(".taro_page_show.taro_page_stationed .detail-page");
      await expect(detail.locator(".detail-title")).toHaveText(publishedTitle);
      expect(await detail.locator(".detail-content").textContent()).toBe("<b>纯文本</b>\n第二行");
      await expect(detail.locator(".detail-content b")).toHaveCount(0);
      await expect(detail.getByRole("listitem")).toHaveText(["步行", "街巷", "建筑", "交通"]);
      const publicUrl = page.url();
      await assertViewport(page, width);
      await detail.getByRole("button", { name: "返回" }).click();
      await page.getByRole("button", { name: /^个人中心，/ }).click();
      await page.getByRole("button", { name: "账号设置" }).click();
      await page.getByRole("button", { name: "我的帖子" }).click();
      const mine = page.getByRole("region", { name: "本人帖子" });
      await assertViewport(page, width);
      await mine.locator(".post-card").filter({ hasText: publishedTitle }).click();
      await detail.getByRole("button", { name: "编辑帖子" }).click();
      await expect(title).toHaveValue(publishedTitle);
      await expect(tag("步行")).toHaveAttribute("aria-pressed", "true");
      await title.fill("");
      await body.fill("修改后加上图片");
      await tag("街巷").click();
      await composer.getByLabel("图片", { exact: true }).setInputFiles(image);
      await expect(composer.getByText("已上传", { exact: true })).toBeVisible();
      await composer.getByRole("button", { name: "保存修改" }).click();
      await expect(composer.getByRole("alert")).toHaveText("请填写标题");
      await title.fill("修改后的标题");
      await composer.getByRole("button", { name: "保存修改" }).click();
      await expect(detail.locator(".detail-content")).toHaveText("修改后加上图片");
      await expect(detail.locator(".detail-title")).toHaveText("修改后的标题");
      await expect(detail.getByRole("listitem")).toHaveText(["步行", "建筑", "交通"]);
      await expect(detail.locator(".post-attachments img")).toBeVisible();
      await detail.getByRole("button", { name: "返回" }).click();
      await expect(mine.getByText("修改后加上图片")).toBeVisible();
      await mine.locator(".post-card").filter({ hasText: "修改后加上图片" }).click();

      const remove = detail.getByRole("button", { name: "删除帖子" });
      await remove.click();
      await expect(page.getByRole("dialog")).toContainText("修改后的标题");
      await page.getByText("取消", { exact: true }).click();
      await expect(remove).toBeEnabled();
      const postId = new URLSearchParams(new URL(publicUrl).hash.split("?")[1]).get("id");
      await fault(page, { method: "DELETE", path: `/posts/${postId}`, failure: "network" });
      await remove.click();
      await page.getByText("删除", { exact: true }).click();
      await expect(detail.getByRole("alert")).toContainText("网络请求失败");
      await remove.click();
      await page.getByText("删除", { exact: true }).click();
      await expect(mine.getByText("修改后加上图片")).toHaveCount(0);
      await expect(mine.locator(".post-card").first()).toBeVisible();
      await page.goto(publicUrl);
      await expect(page.getByText("帖子不可访问")).toBeVisible();
    });

    test("publish custom tag composer lifecycle, validation, dedupe, cap and persistence", async ({ page }) => {
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const composer = page.locator(".publish-page");
      const tagsFieldset = composer.locator("fieldset.publish-tags");
      const count = tagsFieldset.locator(".publish-side-count");
      const addTrigger = tagsFieldset.getByRole("button", { name: "自定义标签", exact: true });
      const tagInput = tagsFieldset.getByRole("textbox", { name: "自定义标签名称", exact: true });
      const confirmAdd = tagsFieldset.getByRole("button", { name: "确认添加标签", exact: true });
      const tagChip = (name: string) => tagsFieldset.getByRole("button", { name, exact: true });

      // 1. Trigger renders inline in tags section and Escape closes cleanly
      await expect(addTrigger).toBeVisible();
      await expect(addTrigger).toHaveAttribute("aria-expanded", "false");
      await expect(count).toHaveText("0 / 5");
      await addTrigger.click();
      await expect(addTrigger).toHaveAttribute("aria-expanded", "true");
      await expect(tagInput).toBeFocused();
      await assertViewport(page, width);
      await page.keyboard.press("Escape");
      await expect(tagInput).toHaveCount(0);
      await expect(addTrigger).toHaveAttribute("aria-expanded", "false");

      // 2. Submitting empty shows inline error without closing
      await addTrigger.click();
      await expect(confirmAdd).toBeDisabled();
      await tagInput.fill("   ");
      await expect(confirmAdd).toBeDisabled();
      await tagInput.press("Enter");
      await expect(tagsFieldset.locator(".publish-tag-add__error")).toHaveText("请输入标签名称");
      await expect(tagInput).toBeVisible();

      // 3. Creating a new custom tag adds chip, auto-selects it, and increments counter (1 / 5)
      await tagInput.fill("河畔夜跑");
      await expect(confirmAdd).toBeEnabled();
      await confirmAdd.click();
      await expect(tagInput).toHaveCount(0);
      await expect(tagChip("河畔夜跑")).toHaveAttribute("aria-pressed", "true");
      await expect(count).toHaveText("1 / 5");

      // 4. Entering an already-existing tag selects it without duplicating
      const walkingCountBefore = await tagChip("步行").count();
      expect(walkingCountBefore).toBe(1);
      await addTrigger.click();
      await tagInput.fill(" 步行 ");
      await tagInput.press("Enter");
      await expect(tagInput).toHaveCount(0);
      await expect(tagChip("步行")).toHaveCount(1);
      await expect(tagChip("步行")).toHaveAttribute("aria-pressed", "true");
      await expect(count).toHaveText("2 / 5");

      // Entering an already-selected tag warns without duplicating
      await addTrigger.click();
      await tagInput.fill("河畔夜跑");
      await tagInput.press("Enter");
      await expect(tagsFieldset.locator(".publish-tag-add__error")).toHaveText("该标签已选中");
      await expect(tagChip("河畔夜跑")).toHaveCount(1);
      await page.keyboard.press("Escape");

      // 5. Reaching 5 / 5 disables the + 自定义标签 button
      for (const name of ["街巷", "建筑", "交通"]) await tagChip(name).click();
      await expect(count).toHaveText("5 / 5");
      await expect(addTrigger).toBeDisabled();

      // Deselecting one tag re-enables + 自定义标签
      await tagChip("交通").click();
      await expect(count).toHaveText("4 / 5");
      await expect(addTrigger).toBeEnabled();

      // 6. Publishing a post with the custom tag persists and displays it on post detail
      await composer.locator('input[placeholder="给帖子一个清楚的标题"]').fill("自定义标签联调帖");
      await composer.locator("textarea").fill("验证自定义标签创建后随帖子持久化展示。");
      await assertViewport(page, width);
      await composer.getByRole("button", { name: "发布帖子", exact: true }).click();
      const detail = page.locator(".taro_page_show.taro_page_stationed .detail-page");
      await expect(detail.locator(".detail-title")).toHaveText("自定义标签联调帖");
      await expect(detail.getByRole("listitem")).toHaveText(["河畔夜跑", "步行", "街巷", "建筑"]);
      await assertViewport(page, width);
    });
  });
}

test("pending posts remain private and restricted posts cannot be changed", async ({ page }) => {
  await signIn(page);
  await page.goto("/#/pages/publish/index?communityId=1&sectionId=2");
  const composer = page.locator(".publish-page");
  await expect(composer.getByRole("region", { name: "发帖规则" })).toContainText("提交后须审核通过才会公开");
  const title = composer.locator('input[placeholder="给帖子一个清楚的标题"]');
  await title.fill("待审核路线分享");
  const publish = composer.getByRole("button", { name: "发布帖子", exact: true });
  await publish.click();
  await expect(composer.getByRole("alert")).toContainText("请填写正文或添加至少一个已就绪的附件");
  await title.clear();
  await composer.getByLabel("图片", { exact: true }).setInputFiles(image);
  await expect(composer.getByText("已上传", { exact: true })).toBeVisible();
  await publish.click();
  await expect(composer.getByRole("alert")).toHaveText("请填写标题");
  await title.fill("待审核路线分享");
  await publish.click();
  await expect(page.locator(".detail-title")).toHaveText("待审核路线分享");
  await expect(page.getByText("帖子正在审核，暂时无法编辑或删除。")).toBeVisible();
  await expect(page.getByRole("button", { name: "编辑帖子" })).toHaveCount(0);
  const privateUrl = page.url();
  await page.reload();
  await expect(page.locator(".detail-title")).toHaveText("待审核路线分享");
  await page.goto(privateUrl.replace("&mine=1", ""));
  await expect(page.getByText("帖子不可访问")).toBeVisible();
  await page.goto("/#/pages/post-detail/index?id=24");
  await expect(page.getByText("帖子已锁定，暂时无法编辑或删除。")).toBeVisible();
  await expect(page.getByRole("button", { name: "删除帖子" })).toHaveCount(0);
  await page.goto("/#/pages/post-detail/index?id=1");
  await expect(page.getByText("旧城（已停用）")).toBeVisible();
  await page.getByRole("button", { name: "编辑帖子" }).click();
  const retiredTag = page.getByRole("button", { name: "旧城（已停用）" });
  await expect(retiredTag).toHaveAttribute("aria-pressed", "true");
  await retiredTag.click();
  await expect(retiredTag).toHaveCount(0);
  await page.getByRole("button", { name: "保存修改" }).click();
  await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 1");
  await expect(page.getByText("旧城（已停用）")).toHaveCount(0);

  await page.goto("/");
  await page.getByRole("button", { name: "退出登录" }).click();
  await signIn(page, "newbie");
  await page.goto(privateUrl);
  await expect(page.getByText("帖子不可访问")).toBeVisible();
  await page.goto("/#/pages/post-detail/index?id=1");
  await expect(page.getByRole("heading", { name: "你还没有加入社区" })).toBeVisible();
  await page.getByRole("button", { name: "加入社区", exact: true }).click();
  await expect(page.locator(".detail-title")).toHaveText("城市漫游记录 1");
  await expect(page.getByRole("button", { name: "编辑帖子" })).toHaveCount(0);
  await page.goto("/#/pages/publish/index?id=1");
  await expect(page.getByText("无法打开编辑器")).toBeVisible();
});
