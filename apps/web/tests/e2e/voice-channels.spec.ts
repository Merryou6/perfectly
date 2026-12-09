import { expect, test, type Page } from "@playwright/test";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

declare global {
  interface Window {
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
  await page.getByRole("button", { name: /河边会客厅/ }).click();
  await expect(page.getByRole("region", { name: "语音交流" })).toBeVisible();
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
  test(`mixed channel transmits audio, mutes and releases tracks at ${width}px`, async ({ browser, page }) => {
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
      await page.getByRole("button", { name: "加入语音", exact: true }).click();
      await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
      await peer.getByRole("button", { name: "加入语音", exact: true }).click();
      await expect(peer.getByText("已加入语音", { exact: true })).toBeVisible();
      await expect.poll(() => audioEnergy(page), { timeout: 12_000 }).toBeGreaterThan(0);
      await expect.poll(() => audioEnergy(peer), { timeout: 12_000 }).toBeGreaterThan(0);
      const peerAudio = peer.locator(".channel-voice audio");
      if (await peer.getByRole("button", { name: "播放音频", exact: true }).isVisible()) {
        await peer.getByRole("button", { name: "播放音频", exact: true }).click();
      }
      await expect.poll(() => peerAudio.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
      await peer.getByRole("button", { name: "关闭麦克风", exact: true }).click();
      await expect(page.getByText("林晚 · 已静音")).toBeVisible();
      expect(await peer.evaluate(() => window.voiceTest!.tracks[0].enabled)).toBe(false);
      await peer.getByRole("button", { name: "开启麦克风", exact: true }).click();
      await expect(page.getByText("林晚 · 麦克风开启")).toBeVisible();
      expect(await peer.evaluate(() => window.voiceTest!.tracks[0].enabled)).toBe(true);

      if (width === 375) {
        await page.getByRole("button", { name: "移出 林晚", exact: true }).click();
        await page.getByText("移出", { exact: true }).click();
        await expect(peer.getByRole("alert").filter({ hasText: "你已被移出此语音频道" })).toBeVisible();
        await peer.getByRole("button", { name: "加入语音", exact: true }).click();
        await expect(peer.getByRole("alert").filter({ hasText: "你已被移出此语音频道" })).toBeVisible();
        await peer.getByPlaceholder("发送文字消息").fill("语音断开后继续发文字");
        await peer.getByRole("button", { name: "发送", exact: true }).click();
        await expect(peer.getByText("语音断开后继续发文字", { exact: true })).toBeVisible();
      } else if (width === 768) {
        await peer.getByRole("button", { name: /街巷闲聊/ }).click();
      } else {
        await peer.getByRole("button", { name: "退出语音", exact: true }).click();
      }

      await expect.poll(() => trackStates(peer)).toEqual(["ended"]);
      await expect.poll(() => peer.evaluate(() => window.voiceTest!.connections.map(({ connectionState }) => connectionState))).toEqual(["closed"]);
      await expect(page.getByRole("list", { name: "语音成员" }).getByText(/林晚/)).toHaveCount(0);
      await page.getByRole("button", { name: "退出语音", exact: true }).click();
      await expect.poll(() => trackStates(page)).toEqual(["ended"]);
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
  const join = page.getByRole("button", { name: "加入语音", exact: true });
  await join.click();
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
  await join.click();
  await expect(page.getByText("麦克风权限被拒绝")).toBeVisible();
  await expect(page.getByText("未加入语音", { exact: true })).toBeVisible();
  await page.context().grantPermissions(["microphone"]);
  await join.click();
  await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
  await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/channels/703/voice", failure: "network" }));
  await expect(page.getByText("语音连接已中断，请重新加入")).toBeVisible();
  await expect.poll(() => trackStates(page)).toEqual(["ended"]);
  await join.click();
  await expect(page.getByText("已加入语音", { exact: true })).toBeVisible();
  await page.evaluate(() => window.perfectlyMock!.enqueue({ method: "GET", path: "/channels/703/events",
    failure: { status: 403, message: "频道访问权限已撤销" } }));
  await expect(page.getByText("频道访问权限已撤销")).toBeVisible();
  await expect.poll(() => trackStates(page)).toEqual(["ended", "ended"]);
  await expect(page.getByPlaceholder("发送文字消息")).toHaveCount(0);

  for (const [type, name] of [["VOICE", "线上导览"], ["MIXED", "讨论会"]]) {
    await page.getByRole("button", { name: "新建频道" }).click();
    await page.getByLabel("频道名称").fill(name);
    await page.getByLabel("频道类型").selectOption(type);
    await page.getByRole("button", { name: "创建频道", exact: true }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(join).toBeVisible();
    await expect(page.getByPlaceholder("发送文字消息")).toHaveCount(type === "VOICE" ? 0 : 1);
  }
});
