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
      await page.getByLabel("帖子类型").selectOption("QA");
      await page.getByLabel("问答主题").fill("河边从哪一站下车？");
      await page.locator(".publish-textarea textarea").fill("准备周末去河边。");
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
      await page.getByLabel("帖子类型").selectOption("PREDICTION");
      await page.getByLabel("竞猜主题").fill("哪座桥先通车？");
      await page.getByLabel("选项 1", { exact: true }).fill("西桥");
      await page.getByLabel("选项 2", { exact: true }).fill("东桥");
      await page.getByLabel("截止时间（必填，本地时间）").fill("2099-12-08T18:00");
      await page.locator(".publish-textarea textarea").fill("桥梁维护进展");
      await publish(page);
      const prediction = page.getByRole("region", { name: "竞猜" });
      await expect(prediction).toBeVisible();
      await setTimeWindow(page, 2500, 60000);
      await expect(prediction.getByText(/尚未开始/)).toBeVisible();
      const choice = prediction.getByRole("radio", { name: /西桥/ });
      await expect(choice).toBeDisabled();
      await choice.check();
      await prediction.getByRole("button", { name: "提交预测" }).click();
      await expect(prediction.getByText("我的预测：西桥")).toBeVisible();
      await setTimeWindow(page, -10000, -1000);
      await expect(choice).toBeDisabled();
      await prediction.getByLabel("正确选项").selectOption({ label: "东桥" });
      await prediction.getByRole("button", { name: "公布结果", exact: true }).click();
      await expect(prediction.getByText("公布结果：东桥")).toBeVisible();
      await page.reload();
      await expect(prediction.getByText("公布结果：东桥")).toBeVisible();
      await expect(prediction.getByText("我的预测：西桥")).toBeVisible();
      await page.goto(compose);
      await page.getByLabel("帖子类型").selectOption("LOTTERY");
      await page.getByLabel("抽奖主题").fill("路线手册");
      await page.getByLabel("奖品", { exact: true }).fill("手册一份");
      await page.getByLabel("参与资格").fill("登录用户");
      await page.getByLabel("报名截止时间").fill("2099-12-08T18:00");
      await page.locator(".publish-textarea textarea").fill("报名领取手册");
      await publish(page);
      const lottery = page.getByRole("region", { name: "抽奖" });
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
      await page.getByRole("button", { name: "录音", exact: true }).click();
      await page.getByRole("button", { name: "开始录音" }).click();
      const stop = page.getByRole("button", { name: "停止并添加" });
      await expect(stop).toBeVisible();
      await page.getByRole("button", { name: "涂鸦", exact: true }).click();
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
      await page.getByLabel("复制公开作品").selectOption({ index: 1 });
      await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())).toBe(before);
      await page.getByRole("button", { name: "清空", exact: true }).click();
      await page.getByRole("button", { name: "预览并保存涂鸦" }).click();
      await page.getByLabel("替代文本").fill("画布副本");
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
