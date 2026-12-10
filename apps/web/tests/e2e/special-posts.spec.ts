import { expect, test, type Page } from "@playwright/test";
import type { MockScenario } from "../../src/mocks/transport";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("demo");
  await page.locator('input[placeholder="输入登录密码"]').fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

function assertViewport(page: Page, width: number) {
  return expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
}

function submitPost(page: Page) {
  return page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
}

function postId(page: Page) {
  return new URLSearchParams(new URL(page.url()).hash.split("?")[1]).get("id")!;
}

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const found: string[] = [];
  errors.set(page, found);
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => {
    found.push(route.request().url());
    return route.abort();
  });
  page.on("pageerror", (error) => found.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("Permissions policy violation: unload")) found.push(message.text());
  });
});
test.afterEach(({ page }) => expect(errors.get(page)).toEqual([]));

for (const width of [375, 768, 1440]) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("publish, vote and rate with opt-in comments and effective records", async ({ page, browser }) => {
      console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
      await signIn(page);
      await page.locator(".compose-prompt").click();
      await page.getByLabel("帖子类型").selectOption("POLL");
      await page.getByLabel("投票主题").fill("下次去哪里散步");
      await page.getByLabel("选项 1", { exact: true }).fill("清晨河岸");
      await page.getByLabel("选项 2", { exact: true }).fill("城南长街");
      await page.getByLabel("允许改票").check();
      const multiple = width !== 768;
      if (multiple) await page.getByLabel("选择方式").selectOption("MULTIPLE");
      await page.getByLabel("结果可见性").selectOption("AFTER_PARTICIPATION");
      await page.locator(".publish-textarea textarea").fill("投票选择周末的散步路线。");
      await assertViewport(page, width);
      await submitPost(page);
      const poll = page.getByRole("region", { name: "投票", exact: true });
      await expect(poll.getByText("当前结果未公开")).toBeVisible();
      const pollId = postId(page);
      const first = poll.getByRole(multiple ? "checkbox" : "radio", { name: /^清晨河岸/ });
      const second = poll.getByRole(multiple ? "checkbox" : "radio", { name: /^城南长街/ });
      await first.check();
      const fault: MockScenario = { method: "POST", path: `/posts/${pollId}/poll`,
        failure: { status: 503, message: "投票暂时无法提交" } };
      await page.evaluate((scenario) => window.perfectlyMock!.enqueue(scenario), fault);
      await poll.getByRole("button", { name: "提交投票" }).click();
      await expect(poll.getByRole("alert")).toHaveText("投票暂时无法提交");
      await expect(first).toBeChecked();
      await expect(poll.getByText("当前结果未公开")).toBeVisible();
      await poll.getByRole("button", { name: "提交投票" }).click();
      await expect(poll.getByText("1 人投票", { exact: true })).toBeVisible();
      const comments = page.getByRole("region", { name: "帖子评论" });
      await expect(comments.getByText("还没有评论", { exact: true })).toBeVisible();
      await second.check();
      await poll.getByLabel("同时发布一条评论").check();
      await poll.getByRole("button", { name: "提交投票" }).click();
      const commentBody = multiple ? "投票：清晨河岸、城南长街" : "投票：城南长街";
      await expect(comments.getByText(commentBody, { exact: true })).toBeVisible();
      await expect(poll.getByText("1 人投票", { exact: true })).toBeVisible();
      await assertViewport(page, width);
      await page.reload();
      await expect(second).toBeChecked();
      await expect(comments.getByText(commentBody, { exact: true })).toHaveCount(1);
      await page.evaluate((id) => {
        const key = "perfectly_mock_data_v1";
        const state = JSON.parse(sessionStorage.getItem(key)!);
        state.specialPosts[id].typeConfig.closesAt = new Date(Date.now() - 5000).toISOString();
        sessionStorage.setItem(key, JSON.stringify(state));
      }, pollId);
      await page.reload();
      await expect(poll.getByText(/^已截止/)).toBeVisible();
      await expect(second).toBeDisabled();

      await page.goto("/#/pages/publish/index?communityId=1&sectionId=1");
      await page.getByLabel("帖子类型").selectOption("SCORE");
      await page.getByLabel("打分主题").fill("比较步道");
      await page.getByLabel("对象 1", { exact: true }).fill("旧城线");
      await page.getByRole("button", { name: "添加对象" }).click();
      await page.getByLabel("对象 2", { exact: true }).fill("河堤线");
      await page.getByLabel("最低分").fill("0");
      await page.getByLabel("最高分").fill("8");
      await page.getByLabel("评分说明").fill("关注步行条件");
      await page.locator(".publish-textarea textarea").fill("按这周末路况逐项评价。");
      await submitPost(page);
      const score = page.getByRole("region", { name: "多对象打分", exact: true });
      const oldCity = score.getByRole("combobox", { name: "旧城线", exact: true });
      const river = score.getByRole("combobox", { name: "河堤线", exact: true });
      await oldCity.selectOption("0");
      await score.getByRole("button", { name: "提交打分" }).click();
      await expect(score.getByText("1 人参与", { exact: true })).toBeVisible();
      await expect(oldCity).toBeDisabled();
      await expect(river).toHaveValue("");
      await expect(comments.getByText("还没有评论", { exact: true })).toBeVisible();
      await river.selectOption("8");
      await score.getByLabel("同时发布一条评论").check();
      await score.getByRole("button", { name: "提交打分" }).click();
      await expect(comments.getByText("打分：河堤线 8 分", { exact: true })).toBeVisible();
      await expect(score.getByRole("list", { name: "河堤线评分分布" })).toContainText("8 分 · 1 人");
      await assertViewport(page, width);

      await page.evaluate(() => {
        const key = "perfectly_mock_data_v1";
        const state = JSON.parse(sessionStorage.getItem(key)!);
        state.communities[0].sections[1].postingRules.allowedTypes = ["NORMAL"];
        sessionStorage.setItem(key, JSON.stringify(state));
      });
      await page.goto("/#/pages/publish/index?communityId=1&sectionId=2");
      await page.reload();
      await expect(page.getByLabel("帖子类型").locator("option")).toHaveText(["普通帖子"]);
    });
  });
}
