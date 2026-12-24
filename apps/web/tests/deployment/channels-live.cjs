const assert = require("node:assert/strict");
const { chromium } = require("@playwright/test");
const { resolve } = require("node:path");

const base = process.env.PERFECTLY_LIVE_BASE;
const forceRelay = process.env.PERFECTLY_FORCE_RELAY === "1";
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1") {
  throw new Error("Use a disposable local Perfectly instance.");
}

async function signIn(page, username) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
}

async function setupBrowser(browser) {
  const context = await browser.newContext({ permissions: ["microphone"] });
  await context.addInitScript((relayOnly) => {
    const connections = [];
    const tracks = [];
    const getUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => {
      const stream = await getUserMedia(...args);
      tracks.push(...stream.getAudioTracks());
      return stream;
    };
    window.voiceCaptureStopped = () => !!tracks.length && tracks.every((track) => track.readyState === "ended");
    window.RTCPeerConnection = class extends window.RTCPeerConnection {
      constructor(config) { super(relayOnly ? { ...config, iceTransportPolicy: "relay" } : config); connections.push(this); }
    };
    window.usesSelectedRelay = async () => {
      for (const pc of connections.filter((c) => c.connectionState === "connected")) {
        const stats = await pc.getStats();
        for (const row of stats.values()) {
          if (row.type !== "transport" || !row.selectedCandidatePairId) continue;
          const pair = stats.get(row.selectedCandidatePairId);
          if (stats.get(pair?.localCandidateId)?.candidateType === "relay" && stats.get(pair?.remoteCandidateId)?.candidateType === "relay") return true;
        }
      }
      return false;
    };
    window.receivedVoicePackets = async () => {
      let total = 0;
      for (const pc of connections.filter((c) => c.connectionState === "connected")) {
        const stats = await pc.getStats();
        for (const value of stats.values()) {
          if (value.type === "inbound-rtp" && value.kind === "audio") total += value.packetsReceived;
        }
      }
      return total;
    };
  }, forceRelay);
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  return page;
}

async function main() {
  const health = await fetch(`${base}/api/v1/health`).then((response) => response.json());
  assert.equal(health.data?.disposableAcceptanceDatabase, true, "Refusing to write without the isolated database marker");
  const res = await fetch(`${base}/api/v1/communities?pageSize=10`);
  const { id } = (await res.json()).data.items.find(({ slug }) => slug === "city-walk");
  const browser = await chromium.launch({
    executablePath: process.env.PERFECTLY_E2E_EXECUTABLE,
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--allow-loopback-in-peer-connection", "--disable-features=WebRtcHideLocalIpsWithMdns"],
  });
  try {
    const [owner, reader] = await Promise.all([setupBrowser(browser), setupBrowser(browser)]);
    await Promise.all([signIn(owner, "momo"), signIn(reader, "demo")]);
    const path = `${base}/#/pages/channels/index?communityId=${id}`;
    await owner.goto(path);
    const suffix = Date.now().toString().slice(-8);
    const groupName = `实库分组${suffix}`;
    const text = `实库文字${suffix}`;
    await owner.getByRole("button", { name: "新建分组" }).click();
    await owner.getByLabel("分组名称").fill(groupName);
    await owner.getByRole("button", { name: "创建分组" }).click();
    await owner.getByRole("button", { name: groupName, exact: true }).click({ button: "right" });
    await owner.getByRole("button", { name: "编辑分组", exact: true }).click();
    const renamed = `频道测试${suffix}`;
    await owner.getByLabel("分组名称").fill(renamed);
    await owner.getByRole("button", { name: "保存分组" }).click();
    const createChannel = owner.getByRole("button", { name: `在${renamed}新建频道` });
    await createChannel.click();
    await owner.getByLabel("频道名称").fill(text);
    await owner.getByRole("radio", { name: "文字频道", exact: true }).check();
    const createRoom = owner.waitForResponse(response => response.request().method() === "POST"
      && new URL(response.url()).pathname === "/api/v1/communities/" + id + "/channels");
    const roomTicket = owner.waitForResponse((response) => /\/channels\/\d+\/ticket$/.test(new URL(response.url()).pathname));
    await owner.getByRole("button", { name: "创建频道" }).click();
    await owner.getByRole("heading", { name: text, exact: true }).waitFor();
    const created = await (await createRoom).json();
    assert.equal(created.code, 0, created.message);
    assert.equal(created.data.memberOnly, true);
    const ticket = await (await roomTicket).json();
    assert.equal(ticket.code, 0);
    assert.equal(ticket.data.iceServers, undefined, "a channel login ticket must not expose TURN credentials");
    await reader.goto(path);
    const readerDirectory = reader.getByRole("navigation", { name: "社区频道" });
    await readerDirectory.getByRole("button", { name: text, exact: true }).click();
    for (const page of [owner, reader]) await page.getByText(/实时连接 · 在线 2 人/).waitFor();

    await owner.getByLabel("文字消息").fill("文字频道实库消息");
    await owner.getByLabel("图片", { exact: true }).setInputFiles(resolve(__dirname, "../fixtures/sample-image.png"));
    await owner.getByText("sample-image.png", { exact: true }).waitFor();
    await owner.getByRole("button", { name: "发送", exact: true }).click();
    const message = reader.getByRole("article").filter({ hasText: "文字频道实库消息" });
    await message.locator(".channel-message__attachment").scrollIntoViewIfNeeded();
    await message.getByRole("button", { name: "查看大图 sample-image.png" }).click();
    const imagePreview = reader.getByRole("dialog", { name: "图片预览" });
    await imagePreview.getByRole("img", { name: "sample-image.png" }).waitFor();
    await imagePreview.getByRole("link", { name: "下载 sample-image.png" }).waitFor();
    await reader.getByRole("button", { name: "关闭大图" }).click();
    await message.getByRole("img", { name: "sample-image.png" }).waitFor();
    assert.equal(await message.getByRole("link", { name: "下载 sample-image.png" }).count(), 0);
    const sentMessage = owner.getByRole("article").filter({ hasText: "文字频道实库消息" });
    await sentMessage.hover();
    await sentMessage.getByRole("button", { name: "编辑消息" }).click();
    await owner.getByLabel("编辑文字消息").fill("文字频道实库消息，已编辑");
    await owner.getByRole("button", { name: "保存消息" }).click();
    await reader.getByText("文字频道实库消息，已编辑", { exact: true }).waitFor();
    await sentMessage.hover();
    await sentMessage.getByRole("button", { name: "移除消息" }).click();
    await owner.getByLabel("移除原因").fill("本地验收");
    await owner.getByRole("button", { name: "确认移除" }).click();
    await reader.getByText("文字频道实库消息，已编辑", { exact: true }).waitFor({ state: "detached" });
    console.log("PASS 分组与文字频道创建、实时文字、附件、编辑和移除");

    const voice = `实库语音${suffix}`;
    await createChannel.click();
    await owner.getByLabel("频道名称").fill(voice);
    await owner.getByRole("radio", { name: "语音频道", exact: true }).check();
    await owner.getByRole("button", { name: "创建频道", exact: true }).click();
    const ownerVoice = owner.getByRole("navigation", { name: "社区频道" }).getByRole("button", { name: voice, exact: true });
    await reader.reload();
    const readerVoice = readerDirectory.getByRole("button", { name: voice, exact: true });
    await ownerVoice.click();
    assert.equal(await owner.getByRole("button", { name: "退出语音" }).isDisabled(), true);
    await ownerVoice.dblclick();
    await owner.getByText("已加入语音", { exact: true }).waitFor();
    assert.equal(await owner.getByRole("heading", { name: voice, exact: true }).count(), 0);
    await reader.getByRole("list", { name: `${voice}的在线用户` }).getByText("Momo", { exact: true }).waitFor();
    await ownerVoice.click();
    await readerVoice.dblclick();
    await reader.getByText("已加入语音", { exact: true }).waitFor();
    await readerVoice.click();
    await reader.getByText("momo · 麦克风开 · 已连接", { exact: true }).waitFor();
    await reader.waitForFunction(async () => (await window.receivedVoicePackets()) > 10);
    await owner.getByRole("button", { name: "语音设置", exact: true }).click();
    const settings = owner.getByRole("dialog", { name: "语音设置" });
    await settings.getByRole("button", { name: "麦克风静音", exact: true }).click();
    await settings.getByRole("button", { name: "关闭语音设置", exact: true }).click();
    await reader.getByText("momo · 麦克风关 · 已连接", { exact: true }).waitFor();
    await owner.getByText("demo · 麦克风开 · 已连接", { exact: true }).waitFor();
    await owner.waitForFunction(async () => (await window.receivedVoicePackets()) > 10);
    if (forceRelay) {
      for (const page of [owner, reader]) await page.waitForFunction(async () => window.usesSelectedRelay());
      console.log("PASS 两端已协商并选中 TURN 中继候选，双向音频实际经中继传输");
    }
    await owner.getByRole("button", { name: "移出 demo 的语音" }).click();
    await owner.getByText("移出", { exact: true }).click();
    await reader.getByRole("alert").filter({ hasText: /你已被移出语音/ }).waitFor();
    await reader.waitForFunction(() => window.voiceCaptureStopped());
    await readerVoice.dblclick();
    await reader.getByRole("alert").filter({ hasText: /你已被移出语音/ }).waitFor();
    assert.equal(await reader.getByRole("region", { name: "语音交流" }).count(), 0);
    await owner.getByRole("navigation", { name: "社区频道" }).getByRole("button", { name: text, exact: true }).click();
    await owner.getByLabel("文字消息").waitFor();
    await owner.getByRole("button", { name: "退出语音" }).click();
    await owner.waitForFunction(() => window.voiceCaptureStopped());
    await reader.getByRole("list", { name: `${voice}的在线用户` }).waitFor({ state: "hidden" });
    await owner.getByRole("button", { name: "返回社区首页" }).click();
    await owner.waitForURL(`**/#/pages/feed/index?communityId=${id}`);
    console.log("PASS 同组语音、双向 WebRTC、静音、移出、释放麦克风、返回当前社区");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
