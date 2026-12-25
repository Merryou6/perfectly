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
      const postType = page.getByRole("combobox", { name: "帖子类型" });
      const title = page.locator('input[placeholder="给帖子一个清楚的标题"]');
      await postType.press("ArrowDown");
      await postType.press("ArrowDown");
      await expect(postType).toHaveText("普通帖子");
      await postType.press("Enter");
      await expect(postType).toHaveText("投票");
      await title.fill("周末散步路线投票");
      await page.getByLabel("投票主题").fill("下次去哪里散步");
      await page.getByLabel("选项 1", { exact: true }).fill("清晨河岸");
      await page.getByLabel("选项 2", { exact: true }).fill("城南长街");
      await page.getByLabel("允许改票").check();
      const multiple = width !== 768;
      if (multiple) {
        await page.getByRole("combobox", { name: "选择方式" }).click();
        await page.getByRole("option", { name: "多选", exact: true }).click();
      }
      await page.getByRole("combobox", { name: "结果可见性" }).click();
      await page.getByRole("option", { name: "投票后可见，截止后公开", exact: true }).click();
      const deadline = page.getByRole("button", { name: /^(选择)?截止时间/ });
      const datePicker = page.getByRole("dialog", { name: "投票截止时间" });
      await expect(deadline).toHaveText("选择截止时间");
      await deadline.click();
      const calendar = datePicker.getByRole("group", { name: "日历" });
      const selectedDay = calendar.getByRole("button", { pressed: true });
      await expect(selectedDay).toBeFocused();
      const initialDay = await selectedDay.getAttribute("aria-label");
      await selectedDay.press("ArrowRight");
      const nextDay = calendar.locator("button:focus");
      await expect(nextDay).not.toHaveAttribute("aria-label", initialDay!);
      await nextDay.press("Enter");
      await expect(nextDay).toHaveAttribute("aria-pressed", "true");
      await datePicker.getByRole("textbox", { name: "小时" }).fill("24");
      await datePicker.getByRole("button", { name: "确定", exact: true }).click();
      await expect(datePicker.getByRole("alert")).toBeVisible();
      await datePicker.getByRole("textbox", { name: "小时" }).fill("18");
      await datePicker.getByRole("textbox", { name: "分钟" }).fill("35");
      await datePicker.getByRole("button", { name: "确定", exact: true }).click();
      await expect(datePicker).not.toBeVisible();
      await expect(deadline).toContainText("18:35");
      const confirmedDeadline = await deadline.innerText();
      await deadline.click();
      await datePicker.getByRole("button", { name: "下个月", exact: true }).click();
      await page.keyboard.press("Escape");
      await expect(deadline).toHaveText(confirmedDeadline);
      await page.getByRole("textbox", { name: "正文", exact: true }).fill("投票选择周末的散步路线。");
      await expect(page.getByRole("textbox", { name: "正文", exact: true })).toHaveValue("投票选择周末的散步路线。");
      await assertViewport(page, width);
      await submitPost(page);
      const poll = page.getByRole("region", { name: "投票", exact: true });
      await expect(poll.getByText("当前结果未公开")).toBeVisible();
      await expect(poll.locator("time")).toHaveText(`${confirmedDeadline} 截止`);
      await expect(poll.locator(".poll-option__track")).toHaveCount(0);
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
      const voteLabel = comments.locator(".comment-poll");
      await expect(voteLabel).toContainText(multiple ? "清晨河岸、城南长街" : "城南长街");
      await expect(poll.getByText("100%", { exact: true })).toHaveCount(multiple ? 2 : 1);
      await expect(poll.getByText("1 人投票", { exact: true })).toBeVisible();
      await assertViewport(page, width);
      await page.reload();
      await expect(second).toBeChecked();
      await expect(voteLabel).toHaveCount(1);
      await page.evaluate((id) => {
        const key = "perfectly_mock_data_v1";
        const state = JSON.parse(sessionStorage.getItem(key)!);
        state.specialPosts[id].typeConfig.closesAt = new Date(Date.now() - 5000).toISOString();
        sessionStorage.setItem(key, JSON.stringify(state));
      }, pollId);
      await page.reload();
      await expect(poll.getByText("投票 · 已截止", { exact: true })).toBeVisible();
      await expect(second).toBeDisabled();

      await page.goto("/#/pages/publish/index?communityId=1&sectionId=1");
      await page.getByRole("combobox", { name: "帖子类型" }).click();
      await page.getByRole("option", { name: "多对象打分", exact: true }).click();
      await title.fill("周末步道打分");
      await page.getByLabel("打分主题").fill("比较步道");
      await page.getByLabel("对象 1", { exact: true }).fill("旧城线");
      await page.getByRole("button", { name: "添加对象" }).click();
      await page.getByLabel("对象 2", { exact: true }).fill("河堤线");
      await expect(page.getByLabel(/最低分|最高分/)).toHaveCount(0);
      await page.getByLabel("评分说明").fill("关注步行条件");
      await page.getByRole("textbox", { name: "正文", exact: true }).fill("按这周末路况逐项评价。");
      await submitPost(page);
      const score = page.getByRole("region", { name: "多对象打分", exact: true });
      const oldCity = score.getByRole("article", { name: "旧城线", exact: true });
      const river = score.getByRole("article", { name: "河堤线", exact: true });
      await expect(oldCity.getByRole("group", { name: "给 旧城线 打分" }).getByRole("button")).toHaveCount(5);
      await expect(score.getByRole("combobox", { name: /具体分数/ })).toHaveCount(0);
      await oldCity.getByRole("button", { name: "2 分", exact: true }).click();
      await expect(score.getByText("1 人参与打分", { exact: true })).toBeVisible();
      await expect(oldCity.getByRole("button", { name: "10 分", exact: true })).toBeDisabled();
      await expect(oldCity.getByRole("button", { name: "写一条附带 2 分的评论" })).toBeVisible();
      await expect(river.getByText("点击星星打分")).toBeVisible();
      await expect(comments.getByText("还没有评论", { exact: true })).toBeVisible();
      await river.getByRole("button", { name: "10 分", exact: true }).click();
      await river.getByRole("button", { name: "写一条附带 10 分的评论" }).click();
      await river.getByRole("textbox", { name: "评论 河堤线" }).fill("适合周末散步。");
      await river.getByRole("button", { name: "发布评论", exact: true }).click();
      await expect(comments.getByText("适合周末散步。", { exact: true })).toBeVisible();
      const attached = comments.getByRole("listitem").filter({ hasText: "适合周末散步。" }).locator(".comment-score");
      await expect(attached).toHaveCount(1);
      await expect(attached).toContainText("河堤线");
      await expect(attached).toContainText("10 / 10 分");
      await expect(attached.locator(".comment-score__fill svg")).toHaveCount(5);
      await page.reload();
      await expect(attached).toHaveCount(1);
      await expect(oldCity.getByRole("button", { name: "写一条附带 2 分的评论" })).toBeVisible();
      await expect(river.getByRole("button", { name: "写一条附带 10 分的评论" })).toHaveCount(0);
      await river.getByText("评分分布", { exact: true }).click();
      await expect(river.getByRole("list", { name: "河堤线评分分布" })).toContainText("10 分 · 1 人");
      await comments.getByRole("button", { name: "写评论", exact: true }).click();
      await comments.getByRole("textbox", { name: "发表评论" }).fill("这是普通评论。");
      await comments.getByRole("button", { name: "发布评论", exact: true }).click();
      const normal = comments.getByRole("listitem").filter({ hasText: "这是普通评论。" });
      await expect(normal).toBeVisible();
      await expect(normal.locator(".comment-score")).toHaveCount(0);
      await assertViewport(page, width);

      await page.goto("/#/pages/feed/index?communityId=1");
      const preview = page.locator(".post-card").filter({ hasText: "按这周末路况逐项评价。" }).locator(".score-preview");
      await expect(preview).toContainText("1 人参与打分");
      await expect(preview).toContainText("河堤线");
      await expect(preview).toContainText("10.0");

      await page.evaluate(() => {
        const key = "perfectly_mock_data_v1";
        const state = JSON.parse(sessionStorage.getItem(key)!);
        state.communities[0].sections[1].postingRules.allowedTypes = ["NORMAL"];
        sessionStorage.setItem(key, JSON.stringify(state));
      });
      await page.goto("/#/pages/publish/index?communityId=1&sectionId=2");
      await page.reload();
      await page.getByRole("combobox", { name: "帖子类型" }).click();
      await expect(page.getByRole("listbox", { name: "帖子类型" }).getByRole("option")).toHaveText(["普通帖子"]);
    });
  });
}
