import { expect, test, type Page } from "@playwright/test";
import { chooseDropdown } from "../dropdown.cjs";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

declare global {
  interface Window {
    voicePermission?: { allow(): void; denied: number };
    voiceTest?: { tracks: MediaStreamTrack[]; connections: RTCPeerConnection[] };
  }
}

async function openChannels(page: Page, username: "demo" | "momo") {
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    const connections: RTCPeerConnection[] = [];
    window.voiceTest = { tracks, connections };
    const media = navigator.mediaDevices;
    const getUserMedia = media.getUserMedia.bind(media);
    media.getUserMedia = async (constraints) => {
      const stream = await getUserMedia(constraints);
      tracks.push(...stream.getAudioTracks());
      return stream;
    };
    window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
      construct: (target, args) => {
        const connection = new target(...args);
        connections.push(connection);
        return connection;
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: "社区频道", exact: true }).click();
  await expect(page.locator(".channel-toolbar")).toBeVisible();
}

async function revealDirectory(page: Page) {
  const drawer = page.getByRole("button", { name: "展开频道列表" });
  if (await drawer.isVisible() && await drawer.getAttribute("aria-expanded") === "false") await drawer.click();
}

const voiceEntry = (page: Page, name = "语音频道") => page.getByRole("navigation", { name: "社区频道" })
  .getByRole("button", { name, exact: true });

async function joinFromList(page: Page) {
  await revealDirectory(page);
  await voiceEntry(page).dblclick();
}

async function openMembers(page: Page) {
  await revealDirectory(page);
  await voiceEntry(page).click();
  await expect(page.getByRole("region", { name: "语音交流" })).toBeVisible();
}

async function leaveFromList(page: Page) {
  await revealDirectory(page);
  await page.getByRole("button", { name: "退出语音", exact: true }).click();
}

function monitor(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (/^\/(api|files|channels|communities)\//.test(new URL(request.url()).pathname)) errors.push(request.url());
  });
  page.on("websocket", (socket) => {
    if (new URL(socket.url()).pathname.startsWith("/ws/")) errors.push(socket.url());
  });
  return errors;
}

function trackStates(page: Page) {
  return page.evaluate(() => window.voiceTest!.tracks.map((track) => track.readyState));
}

async function audioEnergy(page: Page) {
  return page.evaluate(async () => {
    let energy = 0;
    for (const connection of window.voiceTest!.connections) {
      if (connection.connectionState !== "connected") continue;
      const stats = await connection.getStats();
      stats.forEach((item) => {
        if (item.type === "inbound-rtp" && item.kind === "audio" && item.packetsReceived > 0) energy += item.totalAudioEnergy ?? 0;
      });
    }
    return energy;
  });
}

for (const width of [375, 768, 1440]) {
  test(`voice channel transmits audio, mutes and releases tracks at ${width}px`, async ({ browser, page }) => {
    console.log(`${browser.browserType().name()} ${browser.version()}, ${width}px`);
    const viewport = { width, height: width === 375 ? 812 : 900 };
    await page.setViewportSize(viewport);
    await page.context().grantPermissions(["microphone"]);
    const peer = await page.context().newPage();
    await peer.setViewportSize(viewport);
    try {
      const errors = monitor(page);
      const peerErrors = monitor(peer);
      await openChannels(page, "momo");
      await openChannels(peer, "demo");
      await revealDirectory(page);
      await voiceEntry(page).click();
      await expect(page.getByRole("heading", { name: "文字频道", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "退出语音" })).toBeDisabled();
      await joinFromList(page);
      await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "文字频道", exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "语音交流" })).toHaveCount(0);
      await openMembers(page);
      await revealDirectory(peer);
      const peerRoster = peer.getByRole("list", { name: "语音频道的在线用户" });
      await expect(peerRoster.getByText("莫默", { exact: true })).toBeVisible();
      await expect(peer.getByRole("heading", { name: "文字频道", exact: true })).toBeVisible();
      await joinFromList(peer);
      await expect(peer.getByText("已加入语音", { exact: true })).toBeVisible();
      await openMembers(peer);
      await expect.poll(() => audioEnergy(page), { timeout: 12_000 }).toBeGreaterThan(0);
      await expect.poll(() => audioEnergy(peer), { timeout: 12_000 }).toBeGreaterThan(0);
      const peerAudio = peer.locator(".channel-voice audio");
      if (await peer.getByRole("button", { name: /^播放.*的语音$/ }).isVisible()) {
        await peer.getByRole("button", { name: /^播放.*的语音$/ }).click();
      }
      await expect.poll(() => peerAudio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
      await revealDirectory(peer);
      await peer.getByRole("button", { name: "语音设置", exact: true }).click();
      const settings = peer.getByRole("dialog", { name: "语音设置" });
      const microphoneMute = settings.getByRole("button", { name: "麦克风静音", exact: true });
      await microphoneMute.click();
      await expect(page.getByText("林晚 · 已静音")).toBeVisible();
      await expect.poll(() => trackStates(peer)).toEqual(["ended"]);
      await microphoneMute.click();
      await expect(page.getByText("林晚 · 麦克风开启")).toBeVisible();
      await expect.poll(() => trackStates(peer)).toEqual(["ended", "live"]);
      if (width === 1440) {
        await settings.getByRole("slider", { name: "收听音量" }).fill("42");
        await expect.poll(() => peerAudio.evaluate((element: HTMLAudioElement) => element.volume)).toBe(0.42);
        await settings.getByRole("button", { name: "收听静音", exact: true }).click();
        await expect.poll(() => peerAudio.evaluate((element: HTMLAudioElement) => element.muted)).toBe(true);
        await settings.getByRole("button", { name: "收听静音", exact: true }).click();
        await expect.poll(() => peerAudio.evaluate((element: HTMLAudioElement) => [element.volume, element.muted])).toEqual([0.42, false]);
      }
      await settings.getByRole("button", { name: "关闭语音设置", exact: true }).click();

      if (width === 375) {
        await page.getByRole("button", { name: "移出 林晚", exact: true }).click();
        await page.getByText("移出", { exact: true }).click();
        await expect(peer.getByRole("alert").filter({ hasText: "你已被移出此语音频道" })).toBeVisible();
        await joinFromList(peer);
        await expect(peer.getByRole("alert").filter({ hasText: "你已被移出此语音频道" })).toBeVisible();
        await expect(peer.getByRole("region", { name: "语音交流" })).toHaveCount(0);
      } else if (width === 768) {
        const before = await audioEnergy(peer);
        await peer.getByRole("button", { name: "文字频道", exact: true }).click();
        await expect(peer.getByPlaceholder("发送文字消息")).toBeVisible();
        await expect.poll(() => audioEnergy(peer)).toBeGreaterThan(before);
        await expect.poll(() => trackStates(peer)).toEqual(["ended", "live"]);
        await leaveFromList(peer);
      } else {
        await leaveFromList(peer);
      }

      await expect.poll(() => trackStates(peer)).toEqual(["ended", "ended"]);
      await expect.poll(() => peer.evaluate(() => window.voiceTest!.connections.map(({ connectionState }) => connectionState))).toEqual(["closed"]);
      await expect(page.getByRole("list", { name: "语音成员" }).getByText(/林晚/)).toHaveCount(0);
      await revealDirectory(page);
      const ownerRoster = page.getByRole("list", { name: "语音频道的在线用户" });
      await expect(ownerRoster.getByText("莫默", { exact: true })).toBeVisible();
      await expect(ownerRoster.getByText("林晚", { exact: true })).toHaveCount(0);
      await leaveFromList(page);
      await expect.poll(() => trackStates(page)).toEqual(["ended"]);
      await expect(ownerRoster).toHaveCount(0);
      await expect(page.getByRole("button", { name: "退出语音", exact: true })).toBeDisabled();
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect([...errors, ...peerErrors]).toEqual([]);
    } finally {
      await peer.close();
    }
  });
}

test("voice admission failure, device denial, disconnect and channel creation", async ({ page }) => {
  await openChannels(page, "momo");
  await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/channels/703/voice",
    failure: { status: 503, message: "语音服务暂不可用" } }));
  await joinFromList(page);
  await expect(page.getByText("语音服务暂不可用")).toBeVisible();
  expect(await trackStates(page)).toEqual([]);
  await page.evaluate(() => {
    const media = navigator.mediaDevices;
    const original = media.getUserMedia;
    media.getUserMedia = () => {
      media.getUserMedia = original;
      return Promise.reject(new DOMException("Test denied permission", "NotAllowedError"));
    };
  });
  await joinFromList(page);
  await expect(page.getByText("麦克风权限被拒绝")).toBeVisible();
  await page.context().grantPermissions(["microphone"]);
  await joinFromList(page);
  await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
  await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/channels/703/voice", failure: "network" }));
  await expect(page.getByText("语音连接已中断，请重新加入")).toBeVisible();
  await expect.poll(() => trackStates(page)).toEqual(["ended"]);
  await joinFromList(page);
  await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
  await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/channels/703/events",
    failure: { status: 403, message: "频道访问权限已撤销" } }));
  await expect(page.getByText("频道访问权限已撤销")).toBeVisible();
  await expect.poll(() => trackStates(page)).toEqual(["ended", "ended"]);
  await expect(page.getByPlaceholder("发送文字消息")).toBeVisible();

  await page.getByRole("button", { name: "新建分组" }).click();
  const groupForm = page.getByRole("dialog", { name: "新建分组" });
  await groupForm.getByLabel("分组名称").fill("活动专区");
  await groupForm.getByRole("button", { name: "创建分组" }).click();
  await page.getByRole("button", { name: "活动专区", exact: true }).click({ button: "right" });
  await page.getByRole("button", { name: "编辑分组", exact: true }).click();
  const rename = page.getByRole("dialog", { name: "编辑分组" });
  await rename.getByLabel("分组名称").fill("活动讨论");
  await rename.getByRole("button", { name: "保存分组" }).click();
  const group = page.getByRole("region", { name: "活动讨论", exact: true });
  for (const [type, name] of [["语音频道", "线上导览"], ["文字频道", "讨论会"]]) {
    await group.getByRole("button", { name: "在活动讨论新建频道" }).click();
    const form = page.getByRole("dialog", { name: "创建频道" });
    await form.getByLabel("频道名称").fill(name);
    await form.getByRole("radio", { name: type }).check();
    await expect(form.getByRole("combobox", { name: "谁可以进入" })).toHaveCount(0);
    await form.getByRole("button", { name: "创建频道", exact: true }).click();
    await expect(group.getByRole("button", { name, exact: true })).toBeVisible();
    if (type === "语音频道") {
      await expect(page.getByRole("heading", { name })).toHaveCount(0);
      await group.getByRole("button", { name, exact: true }).click({ button: "right" });
      await page.getByRole("button", { name: "编辑频道信息", exact: true }).click();
      const editor = page.getByRole("dialog", { name: "编辑频道" });
      await editor.getByLabel("频道简介").fill("同组语音");
      await editor.getByRole("button", { name: "保存频道", exact: true }).click();
      await expect(editor).toHaveCount(0);
    } else {
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await expect(page.getByPlaceholder("发送文字消息")).toBeVisible();
    }
  }
  await page.reload();
  await expect(group.getByRole("button", { name: "线上导览", exact: true })).toBeVisible();
  await expect(group.getByRole("button", { name: "讨论会", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "返回社区首页" }).click();
  await expect(page).toHaveURL(/pages\/feed\/index\?communityId=1/);
});

test.describe("触屏语音设置", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("一次双击只询问一次，换麦、静音和离开后释放原始轨道", async ({ page }) => {
    await openChannels(page, "demo");
    await revealDirectory(page);
    const voice = voiceEntry(page);
    await page.evaluate(() => {
      const media = navigator.mediaDevices;
      const original = media.getUserMedia;
      const attempt = { denied: 0, allow: () => { media.getUserMedia = original; } };
      window.voicePermission = attempt;
      media.getUserMedia = () => {
        attempt.denied++;
        return Promise.reject(new DOMException("Denied", "NotAllowedError"));
      };
    });
    await voice.tap();
    await voice.tap();
    await expect(page.getByRole("alert")).toHaveText("麦克风权限被拒绝");
    const calls = await page.evaluate(() => {
      const attempt = window.voicePermission!;
      attempt.allow();
      return attempt.denied;
    });
    expect(calls).toBe(1);
    await page.context().grantPermissions(["microphone"]);
    await voice.tap();
    await voice.tap();
    await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "语音设置" }).tap();
    const settings = page.getByRole("dialog", { name: "语音设置" });
    const input = settings.getByRole("combobox", { name: "麦克风输入" });
    await expect.poll(() => input.locator("option").count()).toBeGreaterThan(1);
    const [selected] = await input.selectOption({ index: 1 });
    await expect.poll(() => trackStates(page)).toEqual(["ended", "live"]);
    await expect.poll(() => page.evaluate(() => window.voiceTest!.tracks.at(-1)?.getSettings().deviceId)).toBe(selected);
    const mute = settings.getByRole("button", { name: "麦克风静音" });
    await mute.tap();
    await expect.poll(() => trackStates(page)).toEqual(["ended", "ended"]);
    await input.selectOption({ index: 0 });
    await expect(mute).toHaveAttribute("aria-pressed", "true");
    expect(await trackStates(page)).toEqual(["ended", "ended"]);
    await mute.tap();
    await expect.poll(() => trackStates(page)).toEqual(["ended", "ended", "live"]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "语音设置" })).toBeFocused();
    await leaveFromList(page);
    await expect.poll(() => trackStates(page)).toEqual(["ended", "ended", "ended"]);
  });
});
