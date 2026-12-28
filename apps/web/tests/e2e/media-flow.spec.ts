import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { MockScenario } from "../../src/mocks/transport";

const image = path.resolve(__dirname, "../fixtures/sample-image.png");
const movie = path.resolve(__dirname, "../fixtures/sample-video.webm");
const png = (name: string) => ({ name, mimeType: "image/png", buffer: readFileSync(image) });
const webm = (name: string) => ({ name, mimeType: "video/webm", buffer: readFileSync(movie) });

async function inject(page: Page, scenario: MockScenario) {
  await page.evaluate((options) => window.perfectlyMock!.enqueue(options), scenario);
}

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill("demo");
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await expect(page.getByRole("button", { name: /^个人中心，/ })).toBeVisible();
}

const unexpected = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const issues: string[] = [];
  unexpected.set(page, issues);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.protocol === "blob:") return;
    if (url.pathname.startsWith("/api/") || url.port === "3000" ||
        (["fetch", "xhr", "image", "media"].includes(request.resourceType()) &&
          !url.pathname.endsWith(".hot-update.json") &&
          !url.pathname.startsWith("/static/images/pages/feed/wallpapers/"))) {
      issues.push(request.url());
    }
  });
  page.on("pageerror", (error) => issues.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && !message.text().includes("unload is not allowed")) issues.push(message.text());
  });
  await page.route((url) => url.pathname.startsWith("/api/") || url.port === "3000", (route) => route.abort());
  await page.addInitScript(() => {
    const created = new Set<string>();
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = (object) => {
      const url = originalCreate(object);
      created.add(url);
      return url;
    };
    URL.revokeObjectURL = (url) => {
      created.delete(url);
      originalRevoke(url);
    };
    Object.defineProperty(window, "fe04MediaUrls", { value: created });
  });
});
test.afterEach(({ page }) => expect(unexpected.get(page)).toEqual([]));

for (const width of [375, 768, 1440]) {
  test.describe(`H5 ${width}px`, () => {
    test.use({ viewport: { width, height: width === 375 ? 812 : 900 } });

    test("failed attachment upload keeps the post draft until retry", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const body = page.getByRole("textbox", { name: "正文", exact: true });
      const publish = page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true });
      const picker = page.getByLabel("图片", { exact: true });
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("附件上传重试");
      await body.fill("保留正文和未上传的附件");
      await expect(picker).toBeEnabled();
      await inject(page, { method: "POST", path: "/files", failure: "network" });
      await picker.setInputFiles(png("待重试.png"));
      const attachment = page.getByRole("listitem").filter({ hasText: "待重试.png" });
      await expect(attachment.getByText("上传失败", { exact: true })).toBeVisible();
      await publish.click();
      await expect(page.getByText("请重试上传或移除未上传的附件", { exact: true })).toBeVisible();
      await expect(body).toHaveValue("保留正文和未上传的附件");
      const editor = await page.locator(".publish-editor").boundingBox();
      expect(editor).not.toBeNull();
      await page.getByRole("button", { name: "涂鸦", exact: true }).click();
      for (const control of [attachment, page.getByRole("button", { name: "预览并保存涂鸦" })]) {
        const box = await control.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(editor!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(editor!.x + editor!.width + 1);
      }
      await attachment.getByRole("button", { name: "重试上传" }).click();
      await expect(attachment.getByText("已上传", { exact: true })).toBeVisible();
      await publish.click();
      await expect(page.locator(".detail-content")).toHaveText("保留正文和未上传的附件");
      await expect(page.getByRole("region", { name: "帖子附件" }).getByRole("img", { name: "待重试.png" })).toBeVisible();
    });

    test("upload retry, attachment order and actual playback", async ({ page, browser }) => {
      test.info().annotations.push({ type: "browser", description: `${browser.browserType().name()} ${browser.version()}` });
      await signIn(page);
      await page.locator(".compose-prompt").click();
      const picker = page.getByLabel("图片", { exact: true });
      const publish = page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true });
      const editor = page.getByRole("list", { name: "附件顺序" });
      const item = (name: string) => editor.getByRole("listitem").filter({ hasText: name });
      const videoName = "步行样本.webm";
      await expect(picker).toBeEnabled();
      await picker.setInputFiles({ name: "unsupported.txt", mimeType: "text/plain", buffer: Buffer.from("unsupported") });
      await expect(page.getByRole("alert")).toContainText("格式不支持");
      await inject(page, { method: "POST", path: "/files", delayMs: 350, failure: "network" });
      await picker.setInputFiles(png("路牌.png"));
      await expect(item("路牌.png").getByText(/上传中/)).toBeVisible();
      await expect(item("路牌.png").getByText("上传失败", { exact: true })).toBeVisible();
      await item("路牌.png").getByRole("button", { name: "重试上传" }).click();
      await expect(item("路牌.png").getByText("已上传", { exact: true })).toBeVisible();
      await item("路牌.png").getByLabel("替代文本").fill("路口的指示牌");

      await picker.setInputFiles(png("移除样本.png"));
      await expect(item("移除样本.png").getByRole("progressbar")).toBeVisible();
      await item("移除样本.png").getByRole("button", { name: "取消上传" }).click();
      await expect(item("移除样本.png").getByText("已取消上传")).toBeVisible();
      await item("移除样本.png").getByRole("button", { name: "移除", exact: true }).click();
      await expect(item("移除样本.png")).toHaveCount(0);

      await inject(page, { method: "POST", path: "/files", media: { processingMs: 6500 } });
      await page.getByLabel("视频", { exact: true }).setInputFiles(webm(videoName));
      await expect(item(videoName).getByText("视频待处理", { exact: true })).toBeVisible();
      await expect(item(videoName).locator("video")).toHaveCount(0);
      await item(videoName).getByRole("button", { name: "上移" }).click();
      await expect(editor.getByRole("listitem").first()).toContainText(videoName);
      await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill(`附件验收 ${width}`);
      await inject(page, { method: "POST", path: "/posts", failure: { status: 503, message: "发布暂时失败" } });
      await publish.click();
      await expect(page.getByRole("alert")).toContainText("发布暂时失败");
      await expect(item("路牌.png").getByLabel("替代文本")).toHaveValue("路口的指示牌");
      await expect(editor.getByRole("listitem").first()).toContainText(videoName);
      await publish.click();

      const attachments = page.getByRole("region", { name: "帖子附件" });
      await expect(attachments.getByText(/视频待处理|视频处理中/)).toBeVisible();
      await expect(attachments.locator("video")).toHaveCount(0);
      const picture = attachments.getByRole("img", { name: "路口的指示牌" });
      await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(160);
      await attachments.getByRole("button", { name: "查看大图 路口的指示牌" }).click();
      await expect(page.getByRole("dialog", { name: "图片预览" })).toBeVisible();
      await page.getByRole("button", { name: "关闭大图" }).click();
      await expect(page.getByRole("dialog", { name: "图片预览" })).toHaveCount(0);
      await expect(attachments.getByText("视频处理中", { exact: true })).toBeVisible();
      const video = attachments.locator("video");
      await expect(video).toBeVisible({ timeout: 12_000 });
      await expect(video).toHaveAttribute("poster", /^blob:/);
      await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.duration)).toBeGreaterThan(3);
      await video.evaluate((node: HTMLVideoElement) => node.play());
      await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.currentTime)).toBeGreaterThan(0.1);
      await video.evaluate((node: HTMLVideoElement) => { node.pause(); node.currentTime = 2; });
      await expect.poll(() => video.evaluate((node: HTMLVideoElement) => ({ paused: node.paused, time: node.currentTime }))).toEqual({ paused: true, time: 2 });
      const first = attachments.locator(":scope > *").first();
      await expect(first).toHaveAttribute("aria-label", videoName);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);

      await page.reload();
      await expect(page.locator(".detail-title")).toHaveText(`附件验收 ${width}`);
      await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.readyState)).toBeGreaterThan(0);
      await video.evaluate((node: HTMLVideoElement) => {
        Object.defineProperty(window, "fe04Player", { value: node, configurable: true });
        return node.play();
      });
      await page.getByRole("button", { name: "编辑帖子" }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { fe04Player: HTMLVideoElement }).fe04Player.paused)).toBe(true);
      await expect(editor.getByRole("listitem")).toHaveCount(2);
      await item(videoName).getByRole("button", { name: "移除", exact: true }).click();
      await page.getByRole("button", { name: "保存修改", exact: true }).click();
      await expect(attachments.locator("video")).toHaveCount(0);
      await expect(picture).toBeVisible();
      await page.getByRole("button", { name: "返回", exact: true }).click();
      await expect(page.locator(".community-hero__title")).toHaveText("城市漫游");
      await expect.poll(() => page.evaluate(() => (window as unknown as { fe04MediaUrls: Set<string> }).fe04MediaUrls.size)).toBe(0);
    });
  });
}

test("avatar upload and isolated media failures", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: /^个人中心，/ }).click();
  await page.getByRole("button", { name: "编辑主页" }).click();
  await page.getByLabel("上传头像", { exact: true }).setInputFiles(image);
  await page.getByRole("button", { name: "应用裁剪" }).click();
  await page.getByLabel("上传封面", { exact: true }).setInputFiles(image);
  await page.getByRole("button", { name: "应用裁剪" }).click();
  await page.getByRole("button", { name: "保存资料", exact: true }).click();
  await expect(page.getByRole("button", { name: "编辑主页" })).toBeVisible();
  await expect(page.locator(".member-hero__avatar img")).toHaveAttribute("src", /^blob:/);
  await expect(page.locator(".member-hero__cover img")).toHaveAttribute("src", /^blob:/);
  await page.reload();
  await expect(page.locator(".member-hero__cover img")).toHaveAttribute("src", /^blob:/);
  await page.goto("/");
  await expect(page.locator(".app-header__profile img")).toHaveAttribute("src", /^blob:/);
  await page.reload();
  await expect.poll(() => page.locator(".app-header__profile img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(100);

  await page.locator(".compose-prompt").click();
  const picker = page.getByLabel("图片", { exact: true });
  await expect(picker).toBeEnabled();
  await inject(page, { method: "POST", path: "/files", media: { processingError: "样本无法转码", processingMs: 1600 } });
  await page.getByLabel("视频", { exact: true }).setInputFiles(webm("坏视频.webm"));
  await expect(page.getByText("视频待处理")).toBeVisible();
  await inject(page, { method: "POST", path: "/files", media: { contentError: 410 } });
  await picker.setInputFiles(png("已过期.png"));
  await expect(page.getByText("媒体访问已失效")).toBeVisible();
  await inject(page, { method: "POST", path: "/files", media: { availability: "QUARANTINED" } });
  await picker.setInputFiles(png("隔离图.png"));
  await expect(page.getByText("附件已隔离")).toBeVisible();
  await inject(page, { method: "POST", path: "/files", media: { availability: "DELETED" } });
  await picker.setInputFiles(png("已删除图.png"));
  await expect(page.getByText("附件已删除")).toBeVisible();
  await picker.setInputFiles(png("正常图.png"));
  await expect(page.getByText("媒体访问已失效")).toBeVisible();
  await expect(page.getByText("视频处理失败，样本无法转码")).toBeVisible();
  await expect(page.getByRole("img", { name: "正常图.png", exact: true })).toBeVisible();
  await expect(page.locator(".publish-page video")).toHaveCount(0);
  await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("附件失败隔离");
  await page.locator('textarea[placeholder="写下你想分享的内容、问题或见闻。"]').fill("其他附件失败时正文和正常图片仍然可用。");
  await page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
  await expect(page.locator(".detail-content")).toHaveText("其他附件失败时正文和正常图片仍然可用。");
  const attachments = page.getByRole("region", { name: "帖子附件" });
  await expect(attachments.getByRole("img", { name: "正常图.png", exact: true })).toBeVisible();
  await expect(attachments.getByText("媒体访问已失效")).toBeVisible();
  await expect(attachments.getByText("视频处理失败，样本无法转码")).toBeVisible();
  await expect(attachments.getByText(/附件已隔离|附件已删除/)).toHaveCount(0);
  await expect(attachments.locator("video")).toHaveCount(0);
});

test("a video-only post waits for the video to be ready", async ({ page }) => {
  await signIn(page);
  await page.locator(".compose-prompt").click();
  const picker = page.getByLabel("视频", { exact: true });
  await page.locator('input[placeholder="给帖子一个清楚的标题"]').fill("纯视频样本");
  await expect(picker).toBeEnabled();
  await inject(page, { method: "POST", path: "/files", media: { processingMs: 5000 } });
  await picker.setInputFiles(webm("纯视频样本.webm"));
  await expect(page.getByText(/视频待处理|视频处理中/)).toBeVisible();
  const publish = page.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true });
  await publish.click();
  await expect(page.getByRole("alert")).toContainText("视频需等待处理完成");
  await expect(page.locator(".publish-page video")).toBeVisible({ timeout: 12_000 });
  await publish.click();
  await expect(page.getByRole("region", { name: "帖子附件" }).locator("video")).toBeVisible();
});
