import { chooseDropdown } from "../dropdown.cjs";
import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MockScenario } from "../../src/mocks/transport";

const image = readFileSync(path.resolve(__dirname, "../fixtures/sample-image.png"));
const png = (name: string) => ({ name, mimeType: "image/png", buffer: image });
const postCard = (page: Page, id: number) => page.locator(".post-card").filter({ hasText: `城市漫游记录 ${id}` });
const comments = (page: Page) => page.getByRole("region", { name: "帖子评论" });
const rating = (page: Page) => page.getByRole("region", { name: "帖子评分" });

async function inject(page: Page, scenario: MockScenario) {
  await page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);
}

async function login(page: Page, username: string) {
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.locator(".auth-submit")).toHaveCount(0);
}

const issues = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  issues.set(page, errors);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("unload is not allowed")) errors.push(message.text());
  });
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
    errors.push(route.request().url());
    return route.abort();
  });
});
test.afterEach(({ page }) => expect(issues.get(page)).toEqual([]));

for (const width of [375, 768, 1440]) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("comment media, nested reply, edit and rating read back", async ({ page, browser }) => {
      const version = `${browser.browserType().name()} ${browser.version()}`;
      test.info().annotations.push({ type: "browser", description: version });
      if (process.env.PERFECTLY_E2E_URL) console.log(`${version}, ${width}px`);
      await page.goto("/");
      const card = postCard(page, 25);
      await expect(card).toContainText("23 条评论");
      await card.click();
      await expect(rating(page)).toContainText("4 分 · 1 人评分");
      await expect(comments(page).getByRole("button", { name: "登录后评论" })).toBeVisible();
      await comments(page).getByRole("button", { name: "查看 1 条回复" }).click();
      const replies = comments(page).getByRole("list", { name: "回复列表" });
      await expect(replies).toContainText("过桥后沿河一直走，人少一些。");
      await expect(replies.getByRole("button", { name: "回复", exact: true })).toHaveCount(0);
      await comments(page).getByRole("button", { name: "登录后评论" }).click();
      await login(page, "demo");

      await comments(page).getByRole("button", { name: "写评论" }).click();
      const content = comments(page).getByLabel("发表评论", { exact: true });
      const publish = comments(page).getByRole("button", { name: "发布评论", exact: true });
      await publish.click();
      await expect(comments(page).getByRole("alert")).toContainText("请填写正文或添加至少一个已就绪的附件");
      const picker = comments(page).getByLabel("选择附件");
      await expect(picker).toBeEnabled();
      await picker.setInputFiles([png("桥头.png"), png("河岸.png")]);
      const order = comments(page).getByRole("list", { name: "附件顺序" });
      await expect(order.getByText("已上传", { exact: true })).toHaveCount(2);
      await order.getByRole("listitem").first().getByLabel("替代文本").fill("桥头");
      await order.getByRole("listitem").last().getByLabel("替代文本").fill("河岸");
      await order.getByRole("button", { name: "上移" }).last().click();
      await inject(page, { method: "POST", path: "/posts/25/comments", delayMs: 400, failure: "network" });
      await content.fill("河边记录");
      await publish.click();
      await expect(comments(page).getByRole("button", { name: "正在保存" })).toBeDisabled();
      await expect(comments(page).getByRole("alert")).toContainText("网络请求失败");
      await expect(content).toHaveValue("河边记录");
      await expect(order.getByRole("listitem").first().getByLabel("替代文本")).toHaveValue("河岸");
      await content.fill("");
      await publish.click();
      await expect(comments(page).getByText("评论已发布")).toBeVisible();
      const root = comments(page).getByRole("list", { name: "评论列表" }).locator(":scope > li").first();
      const preview = root.getByRole("img", { name: "河岸" });
      await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
      await expect(root.locator(".post-attachments img").first()).toHaveAttribute("alt", "河岸");

      await root.getByRole("button", { name: "回复", exact: true }).click();
      await comments(page).getByLabel("回复 林晚").fill("桥下也有步道。");
      await comments(page).getByRole("button", { name: "发布回复" }).click();
      await expect(root.getByRole("list", { name: "回复列表" })).toContainText("桥下也有步道。");
      await expect(root.getByRole("list", { name: "回复列表" }).getByRole("button", { name: "回复", exact: true })).toHaveCount(0);
      await root.getByRole("button", { name: "编辑评论", exact: true }).first().click();
      const edit = comments(page).getByLabel("编辑评论", { exact: true });
      await expect(order.getByRole("listitem").first().getByLabel("替代文本")).toHaveValue("河岸");
      await edit.fill("<b>河边路线</b>");
      await comments(page).getByRole("button", { name: "保存评论" }).click();
      await expect(root.locator(".comment-body").first()).toHaveText("<b>河边路线</b>");
      await expect(comments(page).getByRole("heading", { name: "评论 25" })).toBeVisible();

      const scores = rating(page).getByLabel("选择分数");
      await chooseDropdown(scores, "2");
      await inject(page, { method: "POST", path: "/posts/25/rating", failure: { status: 503, message: "评分暂时失败" } });
      await rating(page).getByRole("button", { name: "提交评分" }).click();
      await expect(rating(page).getByRole("alert")).toHaveText("评分暂时失败");
      await expect(rating(page)).toContainText("4 分 · 1 人评分");
      await expect(rating(page).getByText(/我的评分/)).toHaveCount(0);
      await expect(scores).toHaveText("2 分");
      await rating(page).getByRole("button", { name: "提交评分" }).click();
      await expect(rating(page)).toContainText("3 分 · 2 人评分");
      await chooseDropdown(scores, "5");
      await rating(page).getByRole("button", { name: "修改评分" }).click();
      await expect(rating(page)).toContainText("4.5 分 · 2 人评分");
      await expect(rating(page).getByRole("button", { name: "修改评分" })).toBeDisabled();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      if (process.env.PERFECTLY_E2E_URL) {
        await page.locator(".post-interactions").evaluate((element) => element.scrollIntoView({ block: "start" }));
        await page.screenshot({ path: path.join(tmpdir(), `perfectly-fe06-${width}.png`) });
      }
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(card).toContainText("25 条评论");
      await expect(card).toContainText("4.5 分 · 2 人评分");
      await card.click();
      await page.reload();
      await expect(rating(page)).toContainText("我的评分 5 分");
      await expect(root.locator(".comment-body").first()).toHaveText("<b>河边路线</b>");
      await expect(preview).toBeVisible();
    });
  });
}

test("initial and next comment pages retry while existing discussion stays visible", async ({ page }) => {
  await page.goto("/");
  const card = postCard(page, 25);
  await expect(card).toBeVisible();
  await inject(page, { method: "GET", path: "/posts/25/interaction", failure: "network" });
  await card.click();
  await expect(page.getByText("互动信息暂时没有加载出来")).toBeVisible();
  await inject(page, { method: "GET", path: "/posts/25/comments", delayMs: 450, failure: "timeout" });
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await expect(comments(page).getByText("正在读取评论")).toBeVisible();
  await expect(comments(page).getByText("评论暂时没有加载出来")).toBeVisible();
  await comments(page).getByRole("button", { name: "重试", exact: true }).click();
  const list = comments(page).getByRole("list", { name: "评论列表" }).locator(":scope > li");
  await expect(list).toHaveCount(20);
  await inject(page, { method: "GET", path: "/posts/25/comments?page=2&pageSize=20", failure: "network" });
  await comments(page).getByRole("button", { name: "加载更多评论" }).click();
  await expect(list).toHaveCount(20);
  await comments(page).getByRole("button", { name: "重试评论" }).click();
  await expect(list).toHaveCount(22);
  await expect(comments(page).getByRole("button", { name: "加载更多评论" })).toHaveCount(0);
  await page.getByRole("button", { name: "返回", exact: true }).click();

  await inject(page, { method: "GET", path: "/posts/25/comments", delayMs: 1400 });
  await card.click();
  await expect(comments(page).getByText("正在读取评论")).toBeVisible();
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await postCard(page, 22).click();
  await expect(comments(page).getByText("还没有评论")).toBeVisible();
  await expect(comments(page)).toContainText("这篇帖子已关闭评论");
  await expect(rating(page)).toHaveCount(0);
});

test("administrator deletion retains replies and restricted interactions follow the response", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await login(page, "momo");
  await postCard(page, 25).click();
  const first = comments(page).getByRole("list", { name: "评论列表" }).locator(":scope > li").first();
  await expect(first).toContainText("傍晚走河边");
  await expect(first.getByRole("button", { name: "编辑评论" })).toHaveCount(0);
  await first.getByRole("button", { name: "删除评论" }).click();
  await page.getByText("取消", { exact: true }).click();
  await expect(first).toContainText("傍晚走河边");
  await inject(page, { method: "DELETE", path: "/comments/521", failure: "network" });
  await first.getByRole("button", { name: "删除评论" }).click();
  await page.getByText("删除", { exact: true }).click();
  await expect(comments(page).getByRole("alert")).toContainText("网络请求失败");
  await expect(first).toContainText("傍晚走河边");
  await first.getByRole("button", { name: "删除评论" }).click();
  await page.getByText("删除", { exact: true }).click();
  await expect(first).toContainText("原评论已删除");
  await expect(first).not.toContainText("傍晚走河边");
  await first.getByRole("button", { name: "查看 1 条回复" }).click();
  await expect(first.getByRole("list", { name: "回复列表" })).toContainText("过桥后沿河");
  await expect(comments(page).getByRole("heading", { name: "评论 22" })).toBeVisible();
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await postCard(page, 24).click();
  await expect(comments(page)).toContainText("帖子已锁定");
  await expect(rating(page).getByLabel("选择分数")).toHaveCount(0);

  await page.getByRole("button", { name: "返回", exact: true }).click();
  await postCard(page, 23).click();
  await comments(page).getByRole("button", { name: "写评论" }).click();
  await comments(page).getByLabel("发表评论", { exact: true }).fill("等待审核的留言");
  await comments(page).getByRole("button", { name: "发布评论", exact: true }).click();
  await expect(comments(page)).toContainText("评论待审核，仅自己可见");
  await expect(comments(page).getByRole("heading", { name: "评论 0" })).toBeVisible();
  await expect(rating(page)).toContainText("范围 1–10 整数分，提交后不可修改。");
  await chooseDropdown(rating(page).getByRole("combobox", { name: "选择分数", exact: true }), "8");
  await rating(page).getByRole("button", { name: "提交评分" }).click();
  await expect(rating(page)).toContainText("我的评分 8 分");
  await expect(rating(page).getByRole("button", { name: "修改评分" })).toHaveCount(0);
  await page.getByRole("button", { name: "返回", exact: true }).click();
  await page.locator(".taro_page_show").getByRole("button", { name: "退出登录", exact: true }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await login(page, "removed");
  await postCard(page, 23).click();
  await expect(comments(page)).toContainText("你在此社区已被禁言");
  await expect(comments(page).getByText("等待审核的留言")).toHaveCount(0);
  await expect(rating(page).getByLabel("选择分数")).toBeEnabled();
  await expect(rating(page).getByText(/我的评分/)).toHaveCount(0);
});
