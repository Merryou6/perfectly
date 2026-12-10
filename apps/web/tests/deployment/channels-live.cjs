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
    const mixed = `实库混合${Date.now().toString().slice(-8)}`;
    await owner.getByRole("button", { name: "新建频道" }).click();
    await owner.getByLabel("频道名称").fill(mixed);
    await owner.getByLabel("频道类型").selectOption("MIXED");
    await owner.getByLabel("仅社区成员可进入").uncheck();
    const roomTicket = owner.waitForResponse((response) => /\/channels\/\d+\/ticket$/.test(new URL(response.url()).pathname));
    await owner.getByRole("button", { name: "创建频道" }).click();
    await owner.getByRole("heading", { name: mixed, exact: true }).waitFor();
    const ticket = await (await roomTicket).json();
    assert.equal(ticket.code, 0);
    assert.equal(ticket.data.iceServers, undefined, "a channel login ticket must not expose TURN credentials");
    await reader.goto(path);
    await reader.getByRole("navigation", { name: "社区频道" }).getByRole("button", { name: new RegExp(mixed) }).click();
    for (const page of [owner, reader]) await page.getByText(/实时连接 · 在线 2 人/).waitFor();

    await owner.getByLabel("文字消息").fill("混合频道实库消息");
    await owner.getByLabel("添加附件", { exact: true }).setInputFiles(resolve(__dirname, "../fixtures/sample-image.png"));
    await owner.getByText("sample-image.png", { exact: true }).waitFor();
    await owner.getByRole("button", { name: "发送", exact: true }).click();
    const message = reader.getByRole("article").filter({ hasText: "混合频道实库消息" });
    await message.getByRole("button", { name: "打开附件：sample-image.png" }).click();
    await message.getByRole("img", { name: "sample-image.png" }).waitFor();
    await message.getByRole("link", { name: "下载 sample-image.png" }).waitFor();
    await owner.getByRole("button", { name: "编辑消息" }).click();
    await owner.getByLabel("编辑文字消息").fill("混合频道实库消息，已编辑");
    await owner.getByRole("button", { name: "保存消息" }).click();
    await reader.getByText("混合频道实库消息，已编辑", { exact: true }).waitFor();
    await owner.getByRole("button", { name: "移除消息" }).click();
    await owner.getByLabel("移除原因").fill("本地验收");
    await owner.getByRole("button", { name: "确认移除" }).click();
    await reader.getByText("混合频道实库消息，已编辑", { exact: true }).waitFor({ state: "detached" });
    console.log("PASS 混合频道创建、跨客户端文字、上传/读取附件、编辑和移除");

    await owner.getByRole("button", { name: "加入语音" }).click();
    await reader.getByRole("button", { name: "加入语音" }).click();
    await owner.getByRole("button", { name: "打开麦克风" }).click();
    await reader.getByText("momo · 麦克风开 · 已连接", { exact: true }).waitFor();
    await reader.waitForFunction(async () => (await window.receivedVoicePackets()) > 10);
    await owner.getByRole("button", { name: "关闭麦克风" }).click();
    await reader.getByText("momo · 麦克风关 · 已连接", { exact: true }).waitFor();
    await reader.getByRole("button", { name: "打开麦克风" }).click();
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
    await reader.getByRole("button", { name: "加入语音" }).click();
    await reader.getByRole("alert").filter({ hasText: /你已被移出语音/ }).waitFor();
    await reader.getByLabel("文字消息").fill("仅移出语音仍可发送文字");
    await reader.getByRole("button", { name: "发送", exact: true }).click();
    await owner.getByText("仅移出语音仍可发送文字", { exact: true }).waitFor();
    await owner.getByRole("button", { name: "退出语音" }).click();
    await owner.waitForFunction(() => window.voiceCaptureStopped());
    console.log("PASS 双向 WebRTC 音频包、麦克风切换、权限移出、文字仍可用、退出释放麦克风");

    await owner.getByRole("button", { name: "新建频道" }).click();
    const voice = `实库纯语音${Date.now().toString().slice(-8)}`;
    await owner.getByLabel("频道名称").fill(voice);
    await owner.getByLabel("频道类型").selectOption("VOICE");
    await owner.getByRole("button", { name: "创建频道" }).click();
    await owner.getByRole("heading", { name: voice, exact: true }).waitFor();
    await owner.getByRole("button", { name: "加入语音" }).click();
    await owner.getByRole("button", { name: "退出语音" }).waitFor();
    assert.equal(await owner.getByLabel("文字消息").count(), 0);
    console.log("PASS 纯语音频道无文字栏，语音可加入");
  } finally {
    await browser.close();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
