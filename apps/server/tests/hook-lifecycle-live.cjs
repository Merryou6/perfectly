const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { setTimeout: pause } = require("node:timers/promises");

const base = process.env.PERFECTLY_LIVE_BASE && new URL(process.env.PERFECTLY_LIVE_BASE);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || base?.hostname !== "127.0.0.1" || base.protocol !== "http:") {
  throw new Error("Use a disposable local Perfectly instance.");
}

async function api(path, { token, data, method = data ? "POST" : "GET", status } = {}) {
  const response = await fetch(new URL("/api/v1" + path, base), {
    method, redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const body = await response.json();
  if (status) assert.equal(response.status, status, path + ": " + body.message);
  else {
    assert(response.ok, path + ": " + body.message);
    assert.equal(body.code, 0, path + ": " + body.message);
  }
  return status ? body : body.data;
}

async function until(read) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const result = await read();
    if (result) return result;
    await pause(100);
  }
  assert.fail("Timed out waiting for the asynchronous hook");
}

async function main() {
  assert(["membership", "presence", "rewards", "channels", "upload"].includes(process.argv[2]));
  if (process.argv[2] === "upload") assert.equal(process.env.PERFECTLY_MODEL_FIXTURE, "1");
  const health = await api("/health");
  assert.equal(health.service, "perfectly-api");
  assert.equal(health.disposableAcceptanceDatabase, true, "Refusing to write without the isolated database marker");

  const tag = randomBytes(5).toString("hex");
  const register = (role) => api("/auth/register", { data: { username: `release_${role}_${tag}`, password: "ReleaseFixture12!" } });
  const [admin, owner, member] = await Promise.all([
    api("/auth/login", { data: { username: "admin", password: "demo12345" } }), register("owner"), register("member"),
  ]);
  const { id: community, sections: [section] } = await api("/communities", {
    token: admin.token, data: { slug: "hook-visible-" + tag, name: "回调可见验收 " + tag, ownerId: owner.user.id, joinApprovalRequired: false },
  });
  const root = "/communities/" + community;
  const token = owner.token;
  const enable = async (event, script) => {
    const hook = await api(root + "/hooks", { token, data: { event, name: event, script } });
    return api("/hooks/" + hook.id, { token, method: "PATCH", data: { version: hook.version, enabled: true } });
  };
  const logs = async hook => (await api("/hooks/" + hook.id + "/runs", { token })).items.reverse().map(item => item.info);
  const join = () => api(root + "/join", { token: member.token, data: {} });
  const leave = () => api(root + "/leave", { token: member.token, data: {} });
  const subscriber = async session => {
    const ticket = await api(root + "/presence-ticket", { token: session.token, data: {} });
    const ws = new WebSocket(base.origin.replace(/^http/, "ws") + "/ws/communities/" + community + "/presence?ticket=" + ticket.ticket);
    const received = [];
    ws.addEventListener("message", event => received.push(JSON.parse(event.data)));
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    return { ws, received, close: async () => { ws.close(); await until(() => ws.readyState === WebSocket.CLOSED); } };
  };
  if (process.argv[2] === "presence") {
    await join();
    const otherSession = await api("/auth/login", { data: { username: member.user.username, password: "ReleaseFixture12!" } });
    assert.equal(otherSession.user.id, member.user.id);
    const online = await enable("USER_ONLINE", 'community.broadcast("欢迎" + user.id)');
    const tabs = [];
    const connect = async session => { const tab = await subscriber(session); tabs.push(tab); return tab; };
    const users = async () => (await logs(online)).map(row => row.userId);
    const welcome = "欢迎" + member.user.id;
    try {
      const first = await connect(member);
      await until(() => first.received.length);
      assert.equal(first.received[0].text, welcome);
      const second = await connect(otherSession);
      await first.close();
      const third = await connect(member);
      await second.close();
      await third.close();
      const short = await connect(otherSession);
      await pause(600);
      assert.deepEqual(await users(), [member.user.id]);
      assert.deepEqual(short.received, []);
      await short.close();
      const start = Date.now();
      console.log("A08", tag, "community", community, "member", member.user.id, "last connection left at", new Date(start).toISOString());
      const observer = await connect(owner);
      await until(() => observer.received.length);
      assert.equal(observer.received[0].text, "欢迎" + owner.user.id);
      await pause(Math.max(0, start + 302000 - Date.now()));
      assert.deepEqual(await users(), [member.user.id, owner.user.id]);
      const elapsed = Date.now() - start;
      const resumed = await connect(member);
      await until(() => resumed.received.length && observer.received.length === 2);
      assert.deepEqual(resumed.received.map(row => row.text), [welcome]);
      assert.equal(observer.received[1].id, resumed.received[0].id);
      assert.deepEqual(await users(), [member.user.id, owner.user.id, member.user.id]);
      console.log("PASS A08", elapsed, "ms offline, 2 sessions, short reconnect merged, long reconnect welcomed once, no replay");
      await leave();
      await api(root + "/presence-ticket", { token: member.token, data: {}, status: 403 });
      await enable("AFTER_MEMBER_JOIN", 'community.broadcast("已加入")');
      const newcomer = await register("new");
      await api(root + "/join", { token: newcomer.token, data: {} });
      await until(() => resumed.ws.readyState === WebSocket.CLOSED && observer.received.length === 3);
      assert.equal(observer.received[2].text, "已加入");
      assert.equal(resumed.received.length, 1);
      console.log("PASS A08 membership revoked, old socket closed without receiving new broadcasts");
    } finally { tabs.forEach(tab => tab.ws.close()); }
    return;
  }
  if (process.argv[2] === "upload") {
    await join();
    await api(root + "/moderation?scope=CLOUD", { token, method: "PUT",
      data: { mode: "MODEL", aiEnabled: true, lowRisk: "PASS", onFailure: "BLOCK" } });
    await api(root + "/moderation", { token, method: "PUT", data: { mode: "PASS" } });
    const upload = await enable("AFTER_FILE_UPLOAD", 'console.log(file.id)');
    const download = await enable("BEFORE_FILE_DOWNLOAD", 'console.log(file.id)');
    const form = new FormData();
    form.set("file", new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5kAAAAASUVORK5CYII=", "base64")], { type: "image/png" }), "reference.png");
    form.set("communityId", String(community));
    form.set("purpose", "CLOUD");
    const response = await fetch(new URL("/api/v1/files", base), { headers: { Authorization: "Bearer " + member.token },
      method: "POST", body: form, signal: AbortSignal.timeout(15000), redirect: "error" });
    const { code, message, data: file } = await response.json();
    assert.equal(code, 0, message);
    assert.equal(file.reviewStatus, "PUBLISHED", file.error);
    const trace = await api("/moderation/" + file.moderationId + "/ai-review?targetType=FILE", { token });
    assert.equal(trace.modelName, "fixture-moderation");
    assert.equal(trace.riskLevel, "LOW");
    await until(async () => (await logs(upload)).length === 1);
    const post = await api("/posts", { token, data: { title: "引用已公开图片", body: "正文", communityId: community, sectionId: section.id, fileIds: [file.id] } });
    assert.equal(post.attachments[0].id, file.id);
    const link = new URL("/api/v1/files/" + file.id + "/download", base);
    const result = await fetch(link, { headers: { Authorization: "Bearer " + token }, redirect: "error", signal: AbortSignal.timeout(5000) });
    assert.equal(result.status, 200);
    assert.deepEqual(Buffer.from(await result.arrayBuffer()), Buffer.from(await form.get("file").arrayBuffer()));
    for (const [hook, actor] of [[upload, member], [download, owner]]) {
      const history = await logs(hook);
      assert.deepEqual(history.map(row => [row.userId, row.status, ...row.logs]), [[actor.user.id, "SUCCESS", file.id]]);
    }
    console.log("PASS A15", tag, file.id, trace.modelName, trace.riskLevel, "E17 once for uploader, reference not counted, E18 once for single download");
    return;
  }
  if (process.argv[2] === "channels") {
    await join();
    const gate = await enable("BEFORE_MESSAGE_SEND", 'if (message.text === "不允许") return false');
    const sent = await enable("AFTER_MESSAGE_SEND", 'console.log(message.text)');
    const directory = await api(root + "/channel-directory", { token });
    const create = kind => api(root + "/channels", { token, data: { groupId: directory.groups[0].id, memberOnly: true, kind, name: kind + tag } });
    const text = await create("TEXT");
    const voice = await create("VOICE");
    const room = item => root + "/channels/" + item.id;
    const sockets = [];
    const connect = async (item, account) => {
      const ticket = await api(room(item) + "/ticket", { token: account.token, data: {} });
      const ws = new WebSocket(base.origin.replace(/^http/, "ws") + "/ws" + room(item) + "?ticket=" + ticket.token);
      sockets.push(ws);
      const messages = [];
      ws.onmessage = event => messages.push(JSON.parse(event.data));
      await until(() => messages.some(message => message.type === "ready"));
      return { messages, send: (type, enabled) => ws.send(JSON.stringify({ type, enabled })) };
    };
    try {
      const observer = await connect(text, owner);
      const path = room(text) + "/messages";
      const message = (body, status) => api(path, { token: member.token, status, data: { body } });
      const mute = muted => api(root + "/members/" + member.user.id, { token, data: { muted }, method: "PATCH" });
      await mute(true);
      await message("禁言期间", 403);
      await mute(false);
      await message("不允许", 403);
      const published = await message("已允许");
      await until(() => observer.messages.some(item => item.type === "message"));
      assert.deepEqual(observer.messages.filter(item => item.type === "message").map(item => item.message.id), [published.id]);
      assert.deepEqual((await api(path, { token })).items.map(item => item.id), [published.id]);
      const speaker = await connect(voice, member);
      for (const enabled of [true, false]) {
        speaker.send("voice", enabled);
        await until(() => speaker.messages.some(row => row.type === "voice.state" && row.enabled === enabled));
      }
      await leave();
      await message("退出后", 403);
      assert.deepEqual((await logs(gate)).map(row => row.status), ["DENIED", "SUCCESS"]);
      assert.deepEqual((await logs(sent)).map(row => row.logs), [["已允许"]]);
      console.log("PASS A14", tag, "mute, revoked membership and voice bypass text hooks, only permitted message persisted and delivered");
    } finally { sockets.forEach(socket => socket.close()); }
    return;
  }
  if (process.argv[2] === "rewards") {
    await join();
    await api(root + "/moderation", { token, method: "PUT", data: { aiEnabled: false } });
    const create = (title, author = member, status) => api("/posts", { token: author.token, status,
      data: { title, body: "正文", communityId: community, sectionId: section.id } });
    const seed = await create("阅读入口", owner);
    const field = (key, kind, defaultValue) => api(root + "/custom-fields", { token, data: { key, name: key, kind, defaultValue,
      public: true, hookEditable: true, adminEditable: true, memberEditable: false } });
    const coins = await field("coins", "NUMBER", 0);
    const text = await field("text", "TEXT", "0");
    const rank = (fieldId, status) => api(root + "/leaderboards", { token, status, data: { fieldId, name: "排行", direction: "DESC", public: true } });
    await rank(text.id, 400);
    const board = await rank(coins.id);
    const balance = async account => (await api(root + "/profiles/" + account.user.id + "/fields", { token: account.token })).fields.find(f => f.id === coins.id).value;
    const read = (visitId, account = member, status) => api("/posts/" + seed.id + "?visitId=" + visitId, { token: account.token, status });
    const revise = (item, script) => api("/hooks/" + item.id, { token, method: "PATCH", data: { name: item.name, event: item.event, version: item.version, script } });
    const notices = async account => (await api("/notifications", { token: account.token })).items.filter(item => item.kind === "COMMUNITY_HOOK");
    const sessions = [await subscriber(member), await subscriber(owner)];
    try {
      let before = await enable("BEFORE_POST_VIEW", "return true");
      const next = await enable("BEFORE_POST_VIEW", 'console.log("继续")');
      const later = await enable("AFTER_POST_VIEW", 'user.fields.coins += 5; user.notify("阅读奖励"); alert("已到账")');
      for (const [index, invalid] of ['user.id = 1', 'user.fields.unknown = 2', 'for(let i=0;i<101;i++)alert("超限")'].entries()) {
        before = await revise(before, 'user.fields.coins++; community.broadcast("撤销"); user.notify("撤销"); ' + invalid);
        assert.equal(before.enabled, true);
        await read("invalid" + index, member, 403);
        assert.equal((await logs(before)).at(-1).status, "ERROR");
      }
      before = await revise(before, 'alert("拦截"); return false');
      const invalidEdit = await api("/hooks/" + before.id, { token, method: "PATCH", status: 400,
        data: { name: before.name, event: before.event, version: before.version, script: "return true;\nif (*)" } });
      assert.match(invalidEdit.message, /第2行第\d+列/);
      assert.deepEqual((await api(root + "/hooks", { token })).find(row => row.id === before.id), before);
      assert.equal((await read("denied", member, 403)).message, "拦截");
      assert.equal((await logs(before)).at(-1).status, "DENIED");
      assert.equal((await logs(next)).length, 0);
      assert.equal((await logs(later)).length, 0);
      assert.equal(await balance(member), 0);
      assert.deepEqual(await notices(member), []);
      assert(sessions.every(tab => tab.received.length === 0));
      await revise(before, "return true");
      console.log("PASS A02/A03/A04", tag, "read-only identity, unknown field, action limit and false all stop later hooks, no partial changes");
      const start = Date.now();
      await Promise.all([read("one"), read("two"), read("one"), read("one", owner)]);
      assert(Date.now() - start < 5000);
      assert.deepEqual((await api(root + "/leaderboards/" + board.id, { token })).items.map(row => row.value), [10, 5]);
      assert.equal((await logs(next)).length, 3);
      assert.equal((await logs(later)).length, 3);
      assert.equal((await notices(member)).length, 2);
      assert.equal((await notices(owner)).length, 1);
      await until(() => sessions[0].received.length === 2 && sessions[1].received.length === 1);
      assert(sessions.every(tab => tab.received.every(item => item.type === "hook.alert" && item.text === "已到账")));
      console.log("PASS A05/A06/A10 nonnumeric rank refused, concurrent visits and retry in", Date.now() - start, "ms, ranks 10/5, private alerts and notifications 2/1");
      const gate = await enable("BEFORE_POST_PUBLISH", 'if(user.fields.coins <= 10) { alert("金币必须大于10"); return false }');
      const reward = await enable("AFTER_POST_PUBLISH", 'user.fields.coins += 10; user.notify("发帖奖励"); community.publishAnnouncement("动态", "达到25")');
      assert.equal((await create("金额不足", member, 403)).message, "金币必须大于10");
      await read("refresh");
      assert.equal(await balance(member), 15);
      const restrict = postingRestricted => api(root + "/members/" + member.user.id, { token, method: "PATCH", data: { postingRestricted } });
      await restrict(true);
      await create("限制发帖", member, 403);
      assert.equal((await logs(gate)).length, 1);
      await restrict(false);
      const word = "pending_" + tag;
      await api("/sensitive-words?communityId=" + community, { token, data: { word, action: "PENDING" } });
      const review = (id, verdict) => api("/moderation/" + id + "/review", { token, data: { targetType: "POST", verdict, reason: "回调验收" } });
      const rejected = await create(word + "拒绝");
      assert.equal(rejected.status, "PENDING");
      await review(rejected.id, "HIDE");
      const pending = await create(word + "通过");
      assert.equal(pending.status, "PENDING");
      assert.equal(await balance(member), 15);
      assert.equal((await logs(reward)).length, 0);
      await review(pending.id, "PASS");
      await until(async () => await balance(member) === 25);
      await review(pending.id, "HIDE");
      await review(pending.id, "PASS");
      await pause(500);
      assert.equal(await balance(member), 25);
      assert.equal(await balance(owner), 5);
      assert.deepEqual((await logs(reward)).map(row => row.userId), [member.user.id]);
      const awarded = (await notices(member)).filter(n => n.message === "发帖奖励");
      assert.equal(awarded.length, 1);
      const notification = "/notifications/" + awarded[0].id;
      await api(notification, { token, status: 404 });
      await api(notification + "/read", { token: member.token, method: "PATCH" });
      assert((await api(notification, { token: member.token })).notification.readAt);
      for (const account of [owner, member]) {
        assert.deepEqual((await api(root + "/announcements", { token: account.token })).items.map(item => item.text), ["动态\n\n达到25"]);
      }
      const commentHook = await enable("AFTER_COMMENT", 'console.log(comment.content)');
      const comments = "/posts/" + pending.id + "/comments";
      const comment = await api(comments, { token: member.token, data: { body: word + "待审评论" } });
      assert.equal(comment.status, "PENDING");
      await api("/moderation/" + comment.id + "/review", { token, data: { targetType: "COMMENT", verdict: "HIDE", reason: "驳回评论" } });
      await api(comments, { token: member.token, data: { body: "直接公开" } });
      assert.deepEqual((await logs(commentHook)).map(row => row.logs), [["直接公开"]]);
      console.log("PASS A09 rejected comment skipped, direct publication recorded once");
      console.log("PASS A09/A10 10 blocked, 15 eligible and pending, 25 after first publication, author notified once, owner 5, announcement persisted");
    } finally { sessions.forEach(tab => tab.ws.close()); }
    return;
  }
  assert.equal(process.argv[2], "membership");
  const field = root => api(root + "/custom-fields", { token, data: { key: "coins", name: "金币", kind: "NUMBER",
    defaultValue: 4, public: true, adminEditable: true, memberEditable: false, hookEditable: true } });
  const coins = await field(root);
  function profile(scope, account, target) {
    const path = scope + "/profiles/" + account.user.id + "/fields";
    return {
      set: value => api(path + "/" + target.id, { token, method: "PUT", data: { value } }),
      read: async () => (await api(path, { token: account.token })).fields.find(item => item.id === target.id).value,
    };
  }
  const current = profile(root, member, coins);
  const other = profile(root, owner, coins);
  await other.set(77);
  const second = await api("/communities", { token: admin.token,
    data: { slug: "hook-control-" + tag, name: "对照社区" + tag, ownerId: owner.user.id, joinApprovalRequired: false } });
  const control = "/communities/" + second.id;
  await api(control + "/join", { token: member.token, data: {} });
  const elsewhere = profile(control, member, await field(control));
  await elsewhere.set(88);
  const script = 'console.log(event.source + ":" + user.fields.coins)';
  const enter = await enable("AFTER_MEMBER_JOIN", script);
  const depart = await enable("AFTER_MEMBER_LEAVE", script);
  const check = async (joins, leaves) => {
    for (const [hook, expected] of [[enter, joins], [depart, leaves]]) {
      const history = await logs(hook);
      assert.deepEqual(history.map(row => row.logs), expected.map(item => [item]));
      assert(history.every(row => row.status === "SUCCESS" && row.userId === member.user.id));
    }
    assert.equal(await other.read(), 77);
    assert.equal(await elsewhere.read(), 88);
  };
  await join();
  await join();
  await current.set(15);
  await leave();
  await leave();
  await check(["USER:4"], ["USER:15"]);
  await api(root, { token, method: "PATCH", data: { joinApprovalRequired: true } });
  const apply = async () => {
    const result = await join();
    assert.equal(result.membership.status, "PENDING");
    return result.joinRequest.id;
  };
  const approve = (id, status) => api(root + "/join-requests/" + id + "/review", { token, status, data: { status: "APPROVED" } });
  const withdrawn = await apply();
  await leave();
  await approve(withdrawn, 409);
  const pending = await apply();
  assert.equal(await apply(), pending);
  assert.notEqual(withdrawn, pending);
  await check(["USER:4"], ["USER:15"]);
  await approve(pending);
  await approve(pending, 409);
  await check(["USER:4", "ADMIN:4"], ["USER:15"]);
  assert.equal(await current.read(), 4);
  await current.set(29);
  const remove = status => api(root + "/members/" + member.user.id, { token, method: "DELETE", status });
  await remove();
  await remove(404);
  await check(["USER:4", "ADMIN:4"], ["USER:15", "ADMIN:29"]);
  await approve(await apply());
  assert.equal(await current.read(), 4);
  await check(["USER:4", "ADMIN:4", "ADMIN:4"], ["USER:15", "ADMIN:29"]);
  console.log("PASS A07", tag, "community", community, "member", member.user.id, "E02 USER:4 ADMIN:4 ADMIN:4, E03 USER:15 ADMIN:29, controls 77/88 unchanged");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
