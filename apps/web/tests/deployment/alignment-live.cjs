const assert = require("node:assert/strict");
const { chromium } = require("@playwright/test");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const base = process.env.PERFECTLY_LIVE_BASE;
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !base || new URL(base).hostname !== "127.0.0.1") throw new Error("Use a disposable local Perfectly instance.");
const heading = `联调帖 ${Date.now()}`;
async function api(path, { token, method = "GET", data } = {}) {
  const response = await fetch(`${base}/api/v1${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const value = await response.json();
  assert.equal(value.code, 0, `${method} ${path}: ${response.status} ${value.message}`);
  return value.data;
}
const login = (username) => api("/auth/login", { method: "POST", data: { username, password: "demo12345" } });
const route = (page, logical) => page.goto(`${base}/#${logical}`);
async function signIn(page, username) {
  await page.goto(base);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await page.getByLabel("用户名", { exact: true }).fill(username);
  await page.getByLabel("密码", { exact: true }).fill("demo12345");
  await page.locator(".auth-submit").click();
  await page.getByRole("button", { name: /^个人中心，/ }).waitFor();
}
async function run() {
  const [demo, owner] = await Promise.all([login("demo"), login("momo")]);
  const directory = await api("/communities?pageSize=10");
  const { id: cid } = directory.items.find(({ slug }) => slug === "city-walk");
  const community = await api(`/communities/${cid}`, {token:demo.token});
  const section = community.sections.find(({ name }) => name === "日常") ?? community.sections[0];
  const post = await api("/posts", { token: demo.token, method: "POST", data: { communityId: cid, sectionId: section.id,
    title: heading, body: "真实联调测试", commentsEnabled: true } });
  const channels = await api(`/communities/${cid}/channel-directory`, { token: owner.token });
  const channel = await api(`/communities/${cid}/channels`, { token: owner.token, method: "POST", data: {
    groupId: channels.groups[0].id, name: `测试频道${Date.now().toString().slice(-8)}`, kind: "TEXT", memberOnly: true,
  } });

  const browser = await chromium.launch({ executablePath: process.env.PERFECTLY_E2E_EXECUTABLE });
  let fails = 0;
  const check = async (name, body) => {
    try { await body(); console.log("PASS", name); }
    catch (error) { fails++; console.error("FAIL", name, error); }
  };
  try {
    await check("真实视频处理和 MP4 分段读取", async () => {
      const video = readFileSync(path.resolve(__dirname, "../fixtures/sample-video.webm"));
      const payload = new FormData();
      payload.set("file", new Blob([video], { type: "video/webm" }), "alignment-fixture.webm");
      payload.set("communityId", String(cid));
      payload.set("purpose", "CLOUD");
      const auth = { Authorization: `Bearer ${demo.token}` };
      const response = await fetch(`${base}/api/v1/files`, { headers: auth, method: "POST", body: payload });
      const upload = await response.json();
      assert.equal(upload.code, 0, upload.message);
      let file = upload.data;
      for (let i = 0; file.status === "PROCESSING" && i < 30; i++) {
        await new Promise((done) => setTimeout(done, 500));
        file = await api(`/files/${file.id}`, { token: demo.token });
      }
      assert.equal(file.status, "READY", file.error);
      assert.equal(file.mimeType, "video/mp4");
      assert.equal(file.reviewStatus, "PUBLISHED");
      const range = await fetch(new URL(file.url, base), { headers: { ...auth, Range: "bytes=0-32" } });
      assert.equal(range.status, 206);
      assert.equal((await range.arrayBuffer()).byteLength, 33);
    });
    const demoContext = await browser.newContext();
    const ownerContext = await browser.newContext();
    const demoPage = await demoContext.newPage();
    const ownerPage = await ownerContext.newPage();
    demoPage.setDefaultTimeout(12_000); ownerPage.setDefaultTimeout(12_000);
    await Promise.all([signIn(demoPage, "demo"), signIn(ownerPage, "momo")]);
    await check("好友申请、收件人同意、好友名单、通知标记已读", async () => {
      const prior = await api(`/social/profiles/${owner.user.id}`, { token: demo.token });
      if (["PENDING","APPROVED"].includes(prior.relationship?.status)) {
        await api(`/friends/${prior.relationship.id}`, { token: demo.token, method: "DELETE" });
      }
      await route(demoPage, `/pages/social/index?userId=${owner.user.id}`);
      const response = demoPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/friends/requests" && r.request().method() === "POST");
      await demoPage.getByRole("button", { name: "发送好友申请" }).click();
      assert.equal((await (await response).json()).code, 0);
      const incoming = await api("/friends/requests?direction=incoming", { token: owner.token });
      assert(incoming.items.some((row) => row.requesterId === demo.user.id));
      await route(ownerPage, `/pages/social/index?userId=${demo.user.id}`);
      await ownerPage.getByRole("button", { name: "接受", exact: true }).click();
      await ownerPage.getByText("已是好友", { exact: true }).waitFor();
      await route(demoPage, "/pages/social/index?tab=notifications");
      const notice = demoPage.getByRole("article").filter({ hasText: "你的好友申请已通过" }).first();
      await notice.getByRole("button", { name: "标记已读", exact: true }).click();
      await notice.getByText(/· 已读/).waitFor();
    });
    await check("真实评论和回复、回读", async () => {
      await route(ownerPage, `/pages/post-detail/index?id=${post.id}`);
      await ownerPage.getByRole("button", { name: "写评论", exact: true }).click();
      await ownerPage.getByLabel("发表评论", { exact: true }).fill("真实评论核对");
      await ownerPage.getByRole("button", { name: "发布评论", exact: true }).click();
      await ownerPage.getByText("真实评论核对", { exact: true }).waitFor();
      await ownerPage.getByRole("button", { name: "回复", exact: true }).first().click();
      await ownerPage.getByLabel(/^回复 /).fill("真实回复核对");
      await ownerPage.getByRole("button", { name: "发布回复", exact: true }).click();
      await ownerPage.getByText("真实回复核对", { exact: true }).waitFor();
      const visitor = await browser.newPage();
      await route(visitor, `/pages/post-detail/index?id=${post.id}&comments=1`);
      await visitor.getByText('你还没有加入社区').waitFor({timeout:10000});
      assert.equal(await visitor.getByText('真实评论核对',{exact:true}).count(),0);
      await route(demoPage, '/pages/post-detail/index?id='+post.id+'&comments=1');
      await demoPage.getByText('真实评论核对',{exact:true}).waitFor();
      await visitor.close();
    });
    await check("文字频道通过真实 WebSocket 双端同步", async () => {
      const enter = (page) => route(page, `/pages/channels/index?communityId=${cid}`);
      await Promise.all([enter(demoPage), enter(ownerPage)]);
      await Promise.all([demoPage, ownerPage].map(async (page) => {
        await page.getByRole("button", { name: channel.name, exact: true }).click();
        await page.getByText(/实时连接 · 在线/).waitFor();
      }));
      await demoPage.getByLabel("文字消息", { exact: true }).fill("真实连接中的双端消息");
      await demoPage.getByRole("button", { name: "发送", exact: true }).click();
      await ownerPage.getByText("真实连接中的双端消息", { exact: true }).waitFor();
      await ownerPage.reload();
      await ownerPage.getByRole("button", { name: channel.name, exact: true }).click();
      await ownerPage.getByText("真实连接中的双端消息", { exact: true }).waitFor();
    });
    await check("社区云盘上传、成员下载、访客拦截、发帖引用", async () => {
      const filename = `联调云盘-${Date.now()}.png`;
      await route(demoPage, `/pages/community-files/index?communityId=${cid}`);
      await demoPage.getByLabel("上传云盘文件", { exact: true }).setInputFiles({
        name: filename, mimeType: "image/png", buffer: readFileSync(path.resolve(__dirname, "../fixtures/sample-image.png")),
      });
      const choice=demoPage.getByRole('checkbox',{name:'选择 '+filename,exact:true});
      await choice.check();
      const download=demoPage.waitForEvent('download');
      await demoPage.locator('.drive-footer').getByRole('button',{name:'下载',exact:true}).click();
      const transfer=await download;
      assert.deepEqual(readFileSync(await transfer.path()),readFileSync(path.resolve(__dirname,'../fixtures/sample-image.png')));
      const visitor=await browser.newPage();
      try {
        await route(visitor,'/pages/community-files/index?communityId='+cid);
        await visitor.getByText('你还没有加入社区').waitFor({timeout:10000});
        assert.equal(await visitor.getByText(filename).count(),0);
      } finally {await visitor.close()}
      await route(demoPage, `/pages/publish/index?communityId=${cid}&sectionId=${section.id}`);
      await demoPage.locator('.publish-title input').fill('云盘引用 '+heading);
      await demoPage.getByRole("button", { name: "云盘文件", exact: true }).click();
      await demoPage.getByRole("button", { name: "从社区云盘选择", exact: true }).click();
      await demoPage.getByRole('checkbox',{name:'引用 '+filename,exact:true}).check();
      await demoPage.getByRole('button',{name:'确认引用',exact:true}).click();
      const response = demoPage.waitForResponse(r=>new URL(r.url()).pathname==="/api/v1/posts" && r.request().method()==="POST");
      await demoPage.locator(".publish-footer").getByRole("button", { name: "发布帖子", exact: true }).click();
      const { code, data } = await (await response).json();
      assert.equal(code, 0); assert.equal(data.attachments[0].name, filename);
    });
    if(process.env.PERFECTLY_MODEL_FIXTURE==="1") await check('装修候选、确认发布、版本差异（隔离模型夹具）',async()=>{
      const {button,publish}=require('./decoration-templates.cjs');
      await route(ownerPage,'/pages/community-admin/index?communityId='+cid+'&tab=decoration');
      const editor=ownerPage.locator('dialog.dc-editor');
      await button(editor,'主题').click();
      await editor.getByLabel('主色十六进制').fill('#1764cc');
      await editor.getByLabel('辅色十六进制').fill('#31'+Date.now().toString().slice(-4));
      await button(editor,'AI装修').click();
      await editor.getByLabel('修改范围').selectOption('all');
      await editor.getByLabel('装修需求').fill('规划城市路线首页');
      await button(editor,'生成候选').click();
      await button(editor,'应用候选').click();
      const result=await publish(ownerPage);
      assert.equal(result.current.document.template,'city');
      const previous=await api('/communities/'+cid+'/decoration/versions/'+result.currentVersionId,{token:owner.token});
      assert.deepEqual(previous.changes,result.current.changes);
      await button(editor,'历史版本').click();
      await editor.getByRole('button',{name:new RegExp('^第'+result.current.versionNo+'版')}).click();
      await button(editor,'回滚到此版本').waitFor();
      const read=await api('/communities/'+cid+'/decoration',{token:demo.token});
      assert.equal(read.versionId,result.currentVersionId);
    });
  } finally { await browser.close(); }
  const special = require("node:child_process").spawnSync(process.execPath, ["apps/server/tests/special-live-smoke.mjs"], {
    stdio: "inherit", env: { ...process.env, PERFECTLY_LIVE_DISPOSABLE: "yes", PERFECTLY_LIVE_API: `${base}/api/v1/` },
  });
  if (fails || special.status !== 0) process.exitCode = 1;
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
