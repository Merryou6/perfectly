import { expect, test } from "@playwright/test";
import { classicDecoration } from "@perfectly/contracts/decoration-policy";
import { clickEditor, loginEditor, tool } from "./admin-navigation";

async function loginAs(page: import("@playwright/test").Page, username: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.locator(".community-hero__title").waitFor();
}

test("G-02: Identicon 默认头像对称、确定、按用户区分色相，自定义头像优先且加载失败回退", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, "demo");

  const identicons = page.locator(".avatar__identicon");
  await expect(identicons.first()).toBeVisible();

  const readPattern = async (locator: import("@playwright/test").Locator) =>
    locator.evaluate((svg) => {
      const group = svg.querySelector("g");
      const color = group?.getAttribute("fill") ?? "";
      const rects = [...svg.querySelectorAll("g rect")].map((r) => [
        Number(r.getAttribute("x")),
        Number(r.getAttribute("y")),
      ]);
      return { viewBox: svg.getAttribute("viewBox"), rendering: svg.getAttribute("shape-rendering"), color, rects };
    });

  const firstBefore = await readPattern(identicons.first());
  expect(firstBefore.viewBox).toBe("0 0 7 7");
  expect(firstBefore.rendering).toBe("crispEdges");
  expect(firstBefore.color).toMatch(/^#[0-9a-f]{6}$/i);
  expect(firstBefore.rects.length).toBeGreaterThanOrEqual(6);
  // Horizontal symmetry around x = 3 (columns 1..5 map x -> 6 - x)
  const cellSet = new Set(firstBefore.rects.map(([x, y]) => `${x},${y}`));
  for (const [x, y] of firstBefore.rects) {
    expect(x).toBeGreaterThanOrEqual(1);
    expect(x).toBeLessThanOrEqual(5);
    expect(cellSet.has(`${6 - x},${y}`)).toBe(true);
  }

  // Deterministic across reload
  await page.reload();
  await page.locator(".community-hero__title").waitFor();
  const firstAfter = await readPattern(identicons.first());
  expect(firstAfter).toEqual(firstBefore);

  // Distinct accounts produce distinct identicon signatures/hues (compare demo vs momo)
  await page.locator(".app-header__logout").click();
  await loginAs(page, "momo");
  const momoPattern = await readPattern(page.locator(".avatar__identicon").first());
  expect(momoPattern).not.toEqual(firstBefore);
  await page.locator(".app-header__logout").click();
  await loginAs(page, "demo");

  // Custom avatarUrl renders <img> first, and broken image falls back to Identicon
  const tinyPng = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=",
    "base64",
  );
  await page.route("https://valid.test/avatar.png", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: tinyPng }),
  );
  await page.route("https://broken.invalid/avatar.png", (route) => route.abort());
  await page.evaluate(() => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const demo = state.accounts.find((a: { user: { username: string } }) => a.user.username === "demo");
    if (demo) demo.user.avatarUrl = "https://valid.test/avatar.png";
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator(".community-hero__title").waitFor();
  await expect(page.locator(".app-header__profile .avatar__image")).toBeVisible();

  await page.evaluate(() => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const demo = state.accounts.find((a: { user: { username: string } }) => a.user.username === "demo");
    if (demo) demo.user.avatarUrl = "https://broken.invalid/avatar.png";
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await page.locator(".community-hero__title").waitFor();
  await expect(page.locator(".app-header__profile .avatar__identicon")).toBeVisible();
});

test("G-03: CommunityIcon 在首页目录和频道侧栏均渲染可见 SVG 矢量图标（明暗模式）", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/");
    const marks = page.locator(".community-nav__mark");
    await expect(marks.first()).toBeVisible();
    const count = await marks.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const svg = marks.nth(i).locator("svg");
      await expect(svg).toHaveCount(1);
      const box = await svg.boundingBox();
      expect(box && box.width >= 10 && box.height >= 10).toBe(true);
      expect((await marks.nth(i).innerText()).trim()).toBe("");
    }
  }

  await loginAs(page, "demo");
  await page.goto("/#/pages/channels/index?communityId=1");
  const railIcons = page.locator(".community-rail svg");
  await expect(railIcons.first()).toBeVisible();
  expect(await railIcons.count()).toBeGreaterThanOrEqual(2);
});

test("G-04: 四套壁纸切换持久化、固定定位不随滚动位移、减弱动效停止壁纸动画", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  const shell = page.locator(".feed-shell");
  const picker = page.getByRole("group", { name: "社区壁纸" });

  for (const [key, label] of [
    ["lake", "晓湖"],
    ["tide", "潮汐"],
    ["dune", "沙丘"],
    ["ribbon", "流光"],
  ] as const) {
    await picker.getByRole("button", { name: label, exact: true }).click();
    await expect(shell).toHaveAttribute("data-wallpaper", key);
    const saved = await page.evaluate(() => localStorage.getItem("perfectly.feed.wallpaper.v1"));
    expect(saved).toBe(key);
    const bg = page.locator(".feed-wallpaper");
    await expect(bg).toBeVisible();
    await expect(bg).toHaveCSS("position", "fixed");
  }

  await page.reload();
  await expect(shell).toHaveAttribute("data-wallpaper", "ribbon");

  // Scroll page and ensure wallpaper viewport rect does not drift
  const beforeRect = await page.locator(".feed-wallpaper").boundingBox();
  await page.evaluate(() => window.scrollTo(0, 600));
  const afterRect = await page.locator(".feed-wallpaper").boundingBox();
  expect(afterRect?.y).toBeCloseTo(beforeRect?.y ?? 0, 1);

  // Reduced motion disables wallpaper animations
  await page.emulateMedia({ reducedMotion: "reduce" });
  const animationName = await page
    .locator(".feed-wallpaper")
    .evaluate((el) => getComputedStyle(el).animationName);
  expect(animationName).toBe("none");
});

test("G-05: 自定义纯色装修不被液态玻璃覆盖、展厅独立玻璃卡片无重复缩略图、暗色回调编辑器与下拉可读", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await loginAs(page, "demo");

  // 1. Custom non-glass solid decoration (explicit glass=0, opacity=96) is NOT overridden by liquid glass
  const solidDoc = classicDecoration();
  solidDoc.theme.glass = 0;
  solidDoc.theme.opacity = 96;
  solidDoc.background.fill = "solid";
  solidDoc.background.media = null;
  solidDoc.theme.background = "#f5efe6";
  await page.evaluate((document) => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const current = { versionId: 901, versionNo: 2, document };
    state.decorations = state.decorations ?? {};
    state.decorations[1] = { state: { current, currentVersionId: 901, revision: 2 }, versions: [current], operations: {} };
    sessionStorage.setItem(key, JSON.stringify(state));
  }, solidDoc);
  await page.reload();
  await page.locator(".community-hero__title").waitFor();
  const customSurface = page.locator(".dc-surface").first();
  await expect(customSurface).not.toHaveAttribute("data-liquid-glass", "1");

  // 2. Gallery block under liquid glass renders independent .dc-media-entry cards with transparent outer block and no duplicate thumbnails
  const galleryDoc = classicDecoration();
  galleryDoc.theme.glass = 20;
  galleryDoc.theme.opacity = 42;
  galleryDoc.pages[0].blocks.gallery1 = {
    id: "gallery1",
    type: "gallery",
    title: "摄影展厅",
    props: { limit: 6 },
  };
  galleryDoc.pages[0].order.unshift("gallery1");
  await page.evaluate((document) => {
    const key = "perfectly_mock_data_v1";
    const state = JSON.parse(sessionStorage.getItem(key)!);
    const current = { versionId: 902, versionNo: 3, document };
    state.decorations[1] = { state: { current, currentVersionId: 902, revision: 3 }, versions: [current], operations: {} };
    sessionStorage.setItem(key, JSON.stringify(state));
  }, galleryDoc);
  await page.reload();
  await page.locator(".community-hero__title").waitFor();
  const galleryBlock = page.locator('.dc-surface[data-liquid-glass="1"] .dc-block-gallery').first();
  await expect(galleryBlock).toBeVisible();
  await expect(galleryBlock).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const mediaEntries = galleryBlock.locator(".dc-media-entry");
  if ((await mediaEntries.count()) > 0) {
    // Nested .post-card__media inside .dc-media-entry with >.dc-list-media must be hidden to avoid duplicate thumbnails
    const duplicateMedia = mediaEntries.first().locator(".post-card__media");
    if ((await duplicateMedia.count()) > 0) {
      await expect(duplicateMedia.first()).toBeHidden();
    }
  }

  // 3. Dark mode CodeMirror hook editor & DropdownSelect readability
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator(".app-header__logout").click();
  await loginAs(page, "momo");
  await page.goto("/#/pages/community-admin/index?communityId=1&tab=hooks");
  await page.getByRole("button", { name: "新建回调", exact: true }).click();
  const cmEditor = page.locator(".hook-source .cm-editor");
  await expect(cmEditor).toBeVisible();
  const cmBg = await cmEditor.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(cmBg).not.toBe("rgb(255, 255, 255)");

  const trigger = page.getByRole("combobox", { name: "触发事件" });
  await trigger.click();
  const listbox = page.getByRole("listbox").first();
  await expect(listbox).toBeVisible();
  const listBg = await listbox.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(listBg).not.toBe("rgb(255, 255, 255)");
});
