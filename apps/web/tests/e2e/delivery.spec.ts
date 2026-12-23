import { chooseDropdown } from "../dropdown.cjs";
import { chooseDate } from "../date-picker.cjs";
import { expect, test, type Page } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

async function login(page: Page, username = "demo") {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

const compose = "/#/pages/publish/index?communityId=1&sectionId=1";
const publish = (page: Page) => page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();

async function setTimeWindow(page: Page, opensIn: number | null, closesIn: number) {
  await page.evaluate(({ opensIn, closesIn }) => {
    const id = new URLSearchParams(location.hash.split("?")[1]).get("id")!;
    const state = JSON.parse(sessionStorage.getItem("perfectly_mock_data_v1")!);
    const config = state.specialPosts[id].typeConfig;
    if (opensIn !== null) config.opensAt = new Date(Date.now() + opensIn).toISOString();
    config.closesAt = new Date(Date.now() + closesIn).toISOString();
    sessionStorage.setItem("perfectly_mock_data_v1", JSON.stringify(state));
  }, { opensIn, closesIn });
  await page.reload();
}

for (const width of [375, 768, 1440]) {
  test.describe(`交付回归 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("question acceptance, prediction boundaries and lottery outcome survive refresh", async ({ page }) => {
      await login(page);
      await page.goto(compose);
      const postType = page.getByRole("combobox", { name: "帖子类型" });
      const body = page.getByRole("textbox", { name: "正文", exact: true });
      await postType.click();
      await page.getByRole("option", { name: "问答", exact: true }).click();
      await page.getByLabel("问答主题").fill("河边从哪一站下车？");
      await body.fill("准备周末去河边。");
      await publish(page);
      const qa = page.getByRole("region", { name: "问答" });
      await qa.getByRole("button", { name: "回答问题" }).click();
      await qa.getByPlaceholder("写下你的回答").fill("在东桥站下车。");
      await qa.getByRole("button", { name: "提交回答" }).click();
      await qa.getByRole("button", { name: "采纳", exact: true }).click();
      await expect(qa.getByText(/已采纳/)).toBeVisible();
      await page.reload();
      await expect(qa.getByText(/已采纳/)).toHaveCount(1);
      await page.goto(compose);
      await postType.click();
      await page.getByRole("option", { name: "竞猜", exact: true }).click();
      await page.getByLabel("竞猜主题").fill("哪座桥先通车？");
      await page.getByLabel("选项 1", { exact: true }).fill("西桥");
      await page.getByLabel("选项 2", { exact: true }).fill("东桥");
      await chooseDropdown(page.getByRole("combobox", { name: "结果可见性", exact: true }), { label: "截止后公开" });
      await chooseDate(page, "截止时间", new Date(Date.now() + 86400000).toISOString().slice(0, 10), { time: "18:00" });
      await body.fill("桥梁维护进展");
      await publish(page);
      const prediction = page.getByRole("region", { name: "竞猜" });
      await expect(prediction).toBeVisible();
      const predictionComposer = prediction.getByRole("button", { name: "写一条附带竞猜选项的评论" });
      const comments = page.getByRole("region", { name: "帖子评论" });
      const ordinaryComposer = comments.getByRole("button", { name: "写评论", exact: true });
      await expect(predictionComposer).toHaveCount(0);
      await expect(ordinaryComposer).toBeEnabled();
      await setTimeWindow(page, 2500, 60000);
      await expect(prediction.getByText("竞猜 · 未开始", { exact: true })).toBeVisible();
      const choice = prediction.getByRole("radio", { name: /西桥/ });
      const mine = prediction.locator(".poll-option").filter({ has: page.getByRole("radio", { name: "西桥", exact: true }) });
      const correct = prediction.locator(".poll-option").filter({ has: page.getByRole("radio", { name: "东桥", exact: true }) });
      await expect(choice).toBeDisabled();
      await choice.check();
      await prediction.getByRole("button", { name: "提交预测" }).click();
      await expect(mine.getByText("我的预测", { exact: true })).toBeVisible();
      await expect(prediction.getByText("当前结果未公开")).toBeVisible();
      await expect(prediction.locator(".poll-option__track")).toHaveCount(0);
      await predictionComposer.click();
      const predictionEditor = prediction.getByRole("textbox", { name: "附带竞猜选项：西桥" });
      await expect(predictionEditor).toBeFocused();
      await expect(ordinaryComposer).toBeEnabled();
      await predictionEditor.fill("西桥的护栏已经装好。");
      await prediction.getByRole("button", { name: "发布评论", exact: true }).click();
      const attached = comments.getByRole("listitem").filter({ hasText: "西桥的护栏已经装好。" });
      await expect(attached.getByText("竞猜选项", { exact: true })).toBeVisible();
      await expect(attached.getByText("西桥", { exact: true })).toBeVisible();
      await ordinaryComposer.click();
      await comments.getByRole("textbox", { name: "发表评论", exact: true }).fill("普通评论还可以继续发。");
      await comments.getByRole("button", { name: "发布评论", exact: true }).click();
      const ordinary = comments.getByRole("listitem").filter({ hasText: "普通评论还可以继续发。" });
      await expect(ordinary).toBeVisible();
      await expect(ordinary.getByText("竞猜选项", { exact: true })).toHaveCount(0);
      await setTimeWindow(page, -10000, -1000);
      await expect(choice).toBeDisabled();
      await chooseDropdown(prediction.getByRole("combobox", { name: "正确选项", exact: true }), { label: "东桥" });
      await prediction.getByRole("button", { name: "公布结果", exact: true }).click();
      await expect(correct.getByText("正确答案", { exact: true })).toBeVisible();
      await page.reload();
      await expect(correct.getByText("正确答案", { exact: true })).toBeVisible();
      await expect(mine.getByText("我的预测", { exact: true })).toBeVisible();
      await expect(mine.getByText("100%", { exact: true })).toBeVisible();
      await expect(correct.getByText("0%", { exact: true })).toBeVisible();
      await expect(attached.getByText("西桥", { exact: true })).toBeVisible();
      await expect(ordinary).toBeVisible();
      await page.goto(compose);
      await postType.click();
      await page.getByRole("option", { name: "抽奖", exact: true }).click();
      await page.getByLabel("抽奖主题").fill("路线手册");
      await page.getByLabel("奖品", { exact: true }).fill("手册一份");
      const lotteryNote = page.getByLabel("活动说明（选填）", { exact: true });
      await expect(lotteryNote).toHaveValue("");
      if (width === 768) await lotteryNote.fill("开奖后在社区领取手册。");
      await chooseDate(page, "报名截止时间", new Date(Date.now() + 86400000).toISOString().slice(0, 10), { time: "18:00" });
      await body.fill("报名领取手册");
      await publish(page);
      const lottery = page.getByRole("region", { name: "抽奖" });
      await expect(lottery.getByText("登录后可报名 · 每人可报名一次", { exact: true })).toBeVisible();
      if (width === 768) await expect(lottery.getByText("活动说明：开奖后在社区领取手册。", { exact: true })).toBeVisible();
      else await expect(lottery.getByText(/活动说明/)).toHaveCount(0);
      await lottery.getByRole("button", { name: "立即报名" }).click();
      await expect(lottery.getByText(/1 人已报名/)).toBeVisible();
      await setTimeWindow(page, null, 3500);
      const draw = lottery.getByRole("button", { name: "公布抽奖结果" });
      await expect(draw).toBeDisabled();
      await expect(draw).toBeEnabled({ timeout: 8000 });
      await draw.click();
      await expect(lottery.getByText("你中奖了")).toBeVisible();
      await page.reload();
      await expect(lottery.getByText("你中奖了")).toBeVisible();
      await expect(lottery.getByRole("button", { name: "立即报名" })).toHaveCount(0);
    });

    test("recording plays and a reusable drawing produces an independent copy", async ({ page }) => {
      await page.context().grantPermissions(["microphone"]);
      await login(page);
      await page.goto(compose);
      const toolbar = page.getByRole("group", { name: "添加附件" });
      await expect(toolbar.getByRole("button", { name: "音频", exact: true })).toBeEnabled();
      const measureTools = (group = toolbar, selector = ".attachment-picker") => group.locator(selector).evaluateAll((controls) => {
        const row = controls[0].closest('[role="group"]')!.getBoundingClientRect();
        return controls.map((control) => {
          const style = getComputedStyle(control);
          const bounds = control.getBoundingClientRect();
          const icon = control.querySelector("svg")!.getBoundingClientRect();
          const label = control.querySelector("span")!.getBoundingClientRect();
          return { x: bounds.left - row.left, y: bounds.top - row.top, height: bounds.height,
            font: style.font, gap: label.left - icon.right, centerOffset: (label.top + label.height / 2) - (icon.top + icon.height / 2) };
        });
      });
      const toolsBeforeOpening = await measureTools();
      expect(toolsBeforeOpening).toHaveLength(5);
      for (const control of toolsBeforeOpening) expect(control).toEqual({ ...toolsBeforeOpening[0], x: control.x, centerOffset: 0 });

      await toolbar.getByRole("button", { name: "云盘文件", exact: true }).click();
      const cloud = page.getByRole("group", { name: "云盘文件操作" });
      const cloudButtons = ".attachment-picker, .drive-picker__trigger";
      await expect(cloud.locator(cloudButtons)).toHaveCount(2);
      const [uploadFile, selectFile] = await measureTools(cloud, cloudButtons);
      expect(selectFile).toEqual({ ...uploadFile, x: selectFile.x, centerOffset: 0 });
      await cloud.getByRole("button", { name: "从社区云盘选择" }).click();
      await expect(cloud.locator(".drive-picker__panel")).toBeVisible();
      expect(await measureTools(cloud, cloudButtons)).toEqual([uploadFile, selectFile]);

      await toolbar.getByRole("button", { name: "音频", exact: true }).click();
      const audioTools = page.getByRole("group", { name: "音频操作" });
      await expect(audioTools.getByRole("button", { name: "开始录音" })).toBeEnabled();
      const [uploadAudio, record] = await measureTools(audioTools, ".attachment-picker, .voice-recorder__btn");
      expect(record).toEqual({ ...uploadAudio, x: record.x, centerOffset: 0 });
      await audioTools.getByRole("button", { name: "开始录音" }).click();
      const stop = audioTools.getByRole("button", { name: "停止并添加" });
      await expect(stop).toBeVisible();
      await toolbar.getByRole("button", { name: "涂鸦", exact: true }).click();
      expect(await measureTools()).toEqual(toolsBeforeOpening);
      const canvas = page.getByLabel("涂鸦画布");
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      await page.mouse.move(box.x + 12, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + 80, box.y + 30, { steps: 10 });
      await page.mouse.up();
      await stop.click();
      const audio = page.locator(".attachment-items audio");
      await expect(audio).toBeVisible();
      await audio.evaluate(async (el: HTMLAudioElement) => { await el.play(); });
      await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0);
      await audio.evaluate((el: HTMLAudioElement) => el.pause());
      await page.getByLabel("允许他人复制这幅涂鸦").check();
      await page.getByRole("button", { name: "预览并保存涂鸦" }).click();
      await page.getByLabel("替代文本").fill("河岸简图");
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("语音和河岸简图");
      await publish(page);
      const attachments = page.getByRole("region", { name: "帖子附件" });
      const original = attachments.getByRole("img", { name: "河岸简图" });
      await expect(original).toBeVisible();
      const originalUrl = page.url();
      const pixels = (image: typeof original) => image.evaluate(async (el: HTMLImageElement) => {
        await el.decode();
        const surface = document.createElement("canvas");
        surface.width = el.naturalWidth; surface.height = el.naturalHeight;
        surface.getContext("2d")!.drawImage(el, 0, 0);
        return surface.toDataURL();
      });
      const before = await pixels(original);
      await page.evaluate(() => sessionStorage.removeItem("perfectly_mock_session"));
      await page.reload();
      await login(page, "momo");
      await page.goto(compose);
      await page.getByRole("button", { name: "涂鸦", exact: true }).click();
      await page.getByRole("button", { name: "查找可复用涂鸦" }).click();
      await chooseDropdown(page.getByRole("combobox", { name: "复制公开作品", exact: true }), { index: 1 });
      await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(before);
      await page.getByRole("button", { name: "清空", exact: true }).click();
      await page.getByRole("button", { name: "预览并保存涂鸦" }).click();
      await page.getByLabel("替代文本").fill("画布副本");
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("河岸简图副本");
      await publish(page);
      const copy = attachments.getByRole("img", { name: "画布副本" });
      await expect(copy).toBeVisible();
      expect(await pixels(copy)).not.toBe(before);
      await page.goto(originalUrl);
      await expect(original).toBeVisible();
      expect(await pixels(original)).toBe(before);
    });
  });
}

test("keyboard focus follows login fields and preserves the selected password visibility", async ({ page }) => {
  await page.goto("/#/pages/login/index");
  const user = page.getByLabel("用户名", { exact: true });
  const password = page.getByLabel("密码", { exact: true });
  await user.focus();
  await page.keyboard.type("demo");
  await page.keyboard.press("Tab");
  await expect(password).toBeFocused();
  await page.keyboard.type("demo12345");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "显示密码" })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(password).toHaveAttribute("type", "text");
  await page.keyboard.press("Tab");
  const remember = page.getByRole("checkbox", { name: "记住账号" });
  await expect(remember).toBeFocused();
  await page.keyboard.press("Tab");
  const automatic = page.getByRole("checkbox", { name: "自动登录" });
  await expect(automatic).toBeFocused();
  await page.keyboard.press("Space");
  await expect(automatic).toBeChecked();
  await expect(remember).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(page.locator(".auth-submit")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
});
