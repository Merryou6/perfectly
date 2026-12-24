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
  await api(root + "/join", { token: member.token, data: {} });
  await api(root + "/moderation", { token: owner.token, method: "PUT", data: { aiEnabled: false } });

  const token = owner.token;
  const post = await api("/posts", { token, data: { communityId: community, sectionId: section.id, title: "阅读奖励", body: "公开正文" } });
  const hook = (event, script, status) => api(root + "/hooks", { token, data: { name: event, event, script }, status });
  const patch = (item, data, status) => api("/hooks/" + item.id, { token, method: "PATCH", data: { ...data, version: item.version }, status });
  const logs = async item => (await api("/hooks/" + item.id + "/runs", { token })).items;
  const enable = async (event, script) => patch(await hook(event, script), { enabled: true });
  const read = (id, status) => api("/posts/" + post.id + "?visitId=" + id, { token: member.token, status });
  const fields = {};
  for (const [key, kind, defaultValue] of [["level", "NUMBER", 4], ["attempts", "NUMBER", 0], ["coins", "NUMBER", 0],
    ["note", "TEXT", "原文"], ["flag", "BOOLEAN", true], ["day", "DATE", "2026-12-24"]]) {
    fields[key] = await api(root + "/custom-fields", { token, data: { key, name: key, kind, defaultValue, public: true,
      memberEditable: false, adminEditable: true, hookEditable: key !== "level" } });
  }
  const profile = root + "/profiles/" + member.user.id + "/fields";
  const readFields = async () => Object.fromEntries((await api(profile, { token: member.token })).fields.map(f => [f.key, f.value]));
  const board = await api(root + "/leaderboards", { token, data: { name: "金币榜", fieldId: fields.coins.id, public: true, direction: "DESC" } });
  await api(root + "/hooks", { token: member.token, status: 403 });
  const before = "BEFORE_POST_VIEW", after = "AFTER_POST_VIEW";
  const generate = (prompt, status) => api(root + "/hooks/generate", { token, status, data: { event: after, prompt } });
  if (process.env.PERFECTLY_HOOK_FIXTURE === "yes") {
    const draft = await generate("阅读一次增加5枚金币");
    assert.match(draft.script, /user.fields.coins/);
    assert.equal((await api(root + "/hooks", { token })).length, 0);
    await generate("fixture-invalid", 503);
    await generate("fixture-unavailable", 503);
    assert.equal((await readFields()).coins, 0);
    console.log("PASS 模型协议夹具生成、无效输出与不可用错误，未保存或执行");
  }
  if (process.env.PERFECTLY_HOOK_UNCONFIGURED === "yes") {
    await generate("阅读奖励", 503);
    assert.equal((await api(root + "/hooks", { token })).length, 0);
    console.log("PASS 模型未配置返回503，不影响后续手写脚本");
  }
  await api(root + "/hooks", { token, data: { event: after, name: "旧规则", program: {} }, status: 400 });
  const outsider = await register("other");
  await api("/posts/" + post.id, { token: outsider.token, status: 403 });
  await api(root + "/hooks/generate", { token: member.token, data: { event: after, prompt: "生成" }, status: 403 });
  const gateScript = 'user.fields.attempts++; if (user.fields.level < 5) { alert("等级不足"); return false; }';
  let gate = await enable(before, gateScript);
  let points = await enable(after, 'user.fields.coins += 5;console.log(user.fields.coins)');
  await api("/communities", { token: admin.token, data: { slug: "other-" + tag, name: "其他社区" + tag, ownerId: outsider.user.id } });
  for (const { token } of [member, outsider]) {
    await api(root + "/hooks", { token, status: 403 });
    await api(root + "/hooks", { token, data: { name: before, event: before, script: gateScript }, status: 403 });
    await api(root + "/hooks/generate", { token, data: { event: before, prompt: "生成" }, status: 403 });
    await api("/hooks/" + gate.id + "/runs", { token, status: 403 });
    await api("/hooks/" + gate.id, { token, method: "PATCH", data: { version: gate.version, enabled: false }, status: 403 });
  }
  await api("/posts/" + post.id, { token: outsider.token, status: 403 });
  assert.equal((await logs(gate)).length, 0);
  console.log("PASS 普通成员、其他社区管理员均无管理权限，非成员访问不触发回调");
  assert.equal((await read("blocked", 403)).message, "等级不足");
  assert.equal((await readFields()).attempts, 1);
  assert.equal((await readFields()).coins, 0);
  assert.equal((await logs(gate))[0].info.status, "DENIED");
  await api(profile + "/" + fields.level.id, { token, method: "PUT", data: { value: 5 } });
  await Promise.all([read("visit1"), read("visit2"), read("visit1")]);
  assert.equal((await readFields()).coins, 10);
  assert.equal((await readFields()).attempts, 3);
  assert.equal((await api(root + "/leaderboards/" + board.id, { token })).items[0].value, 10);
  console.log("PASS 拦截保留计数，双请求和重试共加10，排行榜10");
  assert.match((await patch(gate, { name: before, event: before, script: 'return true;\nif (*)' }, 400)).message, /第2行/);
  const change = (item, script) => patch(item, { name: item.event, event: item.event, script });
  const updated = await change(gate, 'user.fields.attempts++;\ncommunity.broadcast("撤销");\nthrow Error("取消")');
  assert.equal(updated.enabled, true);
  await patch(gate, { enabled: false }, 409);
  await read("bad", 403);
  assert.equal((await logs(gate))[0].info.line, 3);
  assert.equal((await readFields()).attempts, 3);
  gate = await change(updated, "while(true){}");
  await read("timeout", 403);
  assert.equal((await logs(gate))[0].info.status, "TIMEOUT");
  gate = await change(gate, gateScript);
  points = await change(points, 'user.fields.note = ""; user.fields.flag = false; user.fields.coins = 0; user.fields.day = "2024-02-29"');
  await read("values");
  assert.deepEqual(await readFields(), { level: 5, attempts: 4, coins: 0, note: "", flag: false, day: "2024-02-29" });
  points = await change(points, 'user.fields.coins = 99; user.fields.day = "2025-02-29"; user.notify("撤销")');
  const later = await enable(after, 'user.fields.coins += 2;user.fields.note = null;');
  await read("invalid");
  assert.equal((await logs(points))[0].info.status, "ERROR");
  assert.equal((await readFields()).coins, 2);
  assert.equal((await readFields()).note, "原文");
  console.log("PASS 版本冲突、异常行号、超时恢复、四类字段、后置回滚后继续");
  const disabled = await patch(later, { enabled: false });
  await api("/hooks/" + later.id + "?version=" + disabled.version, { token, method: "DELETE" });
  assert.equal((await logs(later)).length, 1);
  await patch(gate, { enabled: false });
  await patch(points, { enabled: false });
  const editField = data => api(root + "/custom-fields/" + fields.coins.id, { token, method: "PATCH", data });
  const save = (value, token, status) => api(profile + "/" + fields.coins.id, { token, method: "PUT", data: { value }, status });
  const mayEdit = async token => (await api(profile, { token })).fields.find(f => f.id === fields.coins.id).canEdit;
  assert.equal(await mayEdit(member.token), false);
  assert.equal(await mayEdit(token), true);
  await save(6, member.token, 403);
  await save(6, token);
  await save(null, token);
  await editField({ memberEditable: true, adminEditable: false, constraints: { max: 20 } });
  assert.equal(await mayEdit(member.token), true);
  assert.equal(await mayEdit(token), false);
  await save(6, token, 403);
  const increment = await enable(after, "user.fields.coins += 2");
  await Promise.all([read("mix"), save(9, member.token)]);
  assert([9, 11].includes((await readFields()).coins));
  const capped = await change(increment, 'community.publishAnnouncement("应当撤回"); user.fields.coins += 25');
  const original = (await readFields()).coins;
  await read("cap");
  assert.equal((await logs(capped))[0].info.status, "ERROR");
  assert.equal((await readFields()).coins, original);
  assert(!(await api(root + "/announcements", { token })).items.some(item => item.text === "应当撤回"));
  const revoked = await change(capped, "user.fields.coins++");
  await editField({ hookEditable: false });
  await read("revoked");
  assert.match((await logs(revoked))[0].info.error, /未获准/);
  assert.equal((await readFields()).coins, original);
  await patch(revoked, { enabled: false });
  console.log("PASS 字段分权、并发手工保存、超限回滚、撤权和停用");
  const subscriber = async session => {
    const ticket = await api(root + "/presence-ticket", { token: session.token, data: {} });
    const ws = new WebSocket(base.origin.replace(/^http/, "ws") + "/ws/communities/" + community + "/presence?ticket=" + ticket.ticket);
    const received = [];
    ws.addEventListener("message", event => received.push(JSON.parse(event.data)));
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    return { ws, received };
  };
  const online = await enable("USER_ONLINE", 'community.broadcast("在线" + user.name)');
  const tabs = [];
  try {
    const ownerTab = await subscriber(owner); tabs.push(ownerTab);
    await until(() => ownerTab.received.length === 1);
    const userTab = await subscriber(member); tabs.push(userTab);
    await until(() => userTab.received.length === 1 && ownerTab.received.length === 2);
    tabs.push(await subscriber(member));
    await pause(350);
    assert.equal((await logs(online)).length, 2);
    assert.equal(userTab.received[0].text, ownerTab.received[1].text);
    console.log("PASS E01 双账号广播，多标签合并");
  } finally { tabs.forEach(tab => tab.ws.close()); }
  const enter = await enable("AFTER_MEMBER_JOIN", 'console.log(user.fields.level)');
  const depart = await enable("AFTER_MEMBER_LEAVE", 'console.log(user.fields.level)');
  await api(root + "/leave", { token: member.token, data: {} });
  await api(root + "/join", { token: member.token, data: {} });
  await api(root + "/join", { token: member.token, data: {} });
  assert.equal((await logs(depart))[0].info.logs[0], "5");
  assert.equal((await logs(enter)).length, 1);
  assert.equal((await readFields()).level, 4);
  console.log("PASS E02/E03 离会快照与字段重置");
  const create = (title, postType, special, status) => api("/posts", { token, status, data: {
    communityId: community, sectionId: section.id, title, body: "内容", postType, special,
  } });
  const publish = await enable("BEFORE_POST_PUBLISH", 'if (post.title === "拒绝") return false');
  const announced = await enable("AFTER_POST_PUBLISH", 'community.publishAnnouncement(post.title);user.notify("已公开")');
  await create("拒绝", "NORMAL", undefined, 403);
  const qna = await create("问答", "QNA", {});
  assert.equal((await logs(publish)).length, 2);
  assert.equal((await logs(announced)).length, 1);
  assert.equal((await api(root + "/announcements", { token })).items[0].text, "问答");
  assert((await api("/notifications", { token })).items.some(item => item.kind === "COMMUNITY_HOOK"));
  const reject = await enable("BEFORE_COMMENT", 'if(comment.content === "拒绝") return false');
  const sent = await enable("AFTER_COMMENT", 'console.log(comment.content)');
  const accepted = await enable("AFTER_ANSWER_ACCEPTED", 'console.log(user.name)');
  const comment = (body, status) => api("/posts/" + qna.id + "/comments", { token: member.token, data: { body }, status });
  await comment("拒绝", 403);
  const answer = await comment("答案");
  assert.equal((await logs(reject)).length, 2);
  assert.equal((await logs(sent)).length, 1);
  for (let i = 0; i < 2; i++) await api("/posts/" + qna.id + "/special/resolve", { token, data: { commentId: answer.id } });
  assert.equal((await logs(accepted)).length, 1);
  assert.equal((await logs(accepted))[0].info.userId, member.user.id);
  console.log("PASS E04/E05/E08/E09/E13 发帖与评论拒绝、通知公告及重复采纳");
  const options = ["甲", "乙"], topic = "活动", endsAt = new Date(Date.now() + 3600000).toISOString();
  for (const [type, event, special, inputs] of [
    ["POLL", "AFTER_VOTE", { topic, options, allowChange: true }, [1, 2]],
    ["RATING", "AFTER_RATE", { topic, options }, [{ 1: 4 }, { 2: 8 }]],
    ["LOTTERY", "AFTER_LOTTERY_JOIN", { prize: "贴纸", winnerCount: 1, endsAt }, [{}, {}]],
    ["PREDICTION", "AFTER_PREDICTION_JOIN", { topic, options, startsAt: new Date(Date.now() - 5000).toISOString(), endsAt, allowChange: true }, [1, 2]],
  ]) {
    const action = await enable(event, 'console.log(post.id)');
    const item = await create(type, type, special);
    const attachComment = type === "POLL" || type === "RATING";
    const previous = (await logs(sent)).length;
    for (const [i, value] of inputs.entries()) {
      const data = attachComment && i === 0 ? { value, comment: "随附评论" } : { value };
      await api("/posts/" + item.id + "/special/participate", { token: member.token, data });
    }
    if (attachComment) {
      assert.equal((await logs(sent)).length, previous + 1);
      assert.deepEqual((await logs(sent))[0].info.logs, ["随附评论"]);
    }
    const records = await logs(action);
    assert.equal(records.length, 1);
    assert.equal(records[0].info.status, "SUCCESS");
    console.log("PASS", event, "首次参与后再次提交只触发一次");
  }
  const subject = await create("评论审核顺序", "NORMAL");
  const comments = "/posts/" + subject.id + "/comments";
  const parent = await api(comments, { token: owner.token, data: { body: "一级评论" } });
  const word = "queued_" + tag;
  await api("/sensitive-words?communityId=" + community, { token: owner.token, data: { word, action: "PENDING" } });
  const reply = await api(comments, { token: member.token, data: { body: word, parentId: parent.id } });
  assert.equal(reply.status, "PENDING");
  const afterComment = await enable("AFTER_COMMENT", `if (comment.id === ${reply.id}) console.log(user.id)`);
  const review = (id, targetType, verdict, status) => api(`/moderation/${id}/review`, {
    token: owner.token, data: { targetType, verdict, reason: "隔离验收" }, status,
  });
  const readReply = () => api(`/moderation/${reply.id}?targetType=COMMENT`, { token: owner.token });
  const notices = async () => (await api("/notifications?pageSize=100", { token: owner.token })).items
    .filter(({ kind, data }) => kind === "NEW_COMMENT" && data?.commentId === reply.id);

  await review(subject.id, "POST", "HIDE");
  assert.match((await review(reply.id, "COMMENT", "PASS", 409)).message, /先公开/);
  assert.equal((await readReply()).item.status, "PENDING");

  await review(subject.id, "POST", "PASS");
  await review(parent.id, "COMMENT", "HIDE");
  await review(reply.id, "COMMENT", "PASS", 409);
  assert.equal((await readReply()).item.status, "PENDING");
  assert.equal((await notices()).length, 0);
  assert.equal((await logs(afterComment)).length, 0);

  await review(parent.id, "COMMENT", "PASS");
  await review(reply.id, "COMMENT", "PASS");
  const discussion = await api(`/posts/${subject.id}/discussion?parentId=${parent.id}`, {token});
  assert(discussion.items.some(({ id }) => id === reply.id));
  assert.equal((await notices()).length, 1);
  assert.equal((await until(async () => (await logs(afterComment))[0])).success, true);

  assert.equal((await logs(afterComment))[0].info.userId, member.user.id);
  await review(reply.id, "COMMENT", "HIDE");
  await review(reply.id, "COMMENT", "PASS");
  assert.equal((await notices()).length, 1);
  assert.equal((await logs(afterComment)).length, 1);
  console.log("PASS comment approval waits for both ancestors, then emits its first notification and hook once");
  if (process.env.PERFECTLY_HOOK_DRIVE === "yes") {
    const uploadHook = await enable("AFTER_FILE_UPLOAD", "console.log(file.id)");
    const downloadHook = await enable("BEFORE_FILE_DOWNLOAD", 'console.log(file.id); if (file.name === "refuse.txt") { alert("暂不可下载"); return false; }');
    const policy = mode => api(root + "/moderation?scope=CLOUD", { token, method: "PUT", data: { mode, aiEnabled: false } });
    const upload = async (name, purpose = "CLOUD", uploadId) => {
      const image = name.endsWith(".png");
      const contents = image ? Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5kAAAAASUVORK5CYII=", "base64") : name;
      const payload = new FormData();
      payload.set("file", new Blob([contents], { type: image ? "image/png" : "text/plain" }), name);
      payload.set("communityId", String(community));
      payload.set("purpose", purpose);
      if (uploadId) payload.set("uploadId", uploadId);
      const response = await fetch(new URL("/api/v1/files", base), { headers: { Authorization: "Bearer " + member.token }, method: "POST", body: payload });
      const body = await response.json();
      assert.equal(body.code, 0, body.message);
      assert.equal(body.data.status, "READY", body.data.error);
      return body.data;
    };
    await policy("PASS");
    const files = [];
    for (const name of ["left.txt", "refuse.txt", "right.txt"]) files.push(await upload(name));
    const image = await upload("preview.png");
    await upload("direct.png", "POST");
    await until(async () => (await logs(uploadHook)).length === 4);
    assert.equal((await upload("preview.png", "CLOUD", image.id)).id, image.id);
    const content = (file, suffix, auth = token, headers = {}) => fetch(new URL("/api/v1/files/" + file.id + suffix, base), {
      headers: { Authorization: "Bearer " + auth, ...headers }, signal: AbortSignal.timeout(5000),
    });
    assert.equal((await content(image, "/content")).status, 200);
    assert.equal((await content(image, "/content", token, { Range: "bytes=0-3" })).status, 206);
    assert([403, 404].includes((await content(image, "/download", outsider.token)).status));
    assert.equal((await logs(downloadHook)).length, 0);
    const results = await Promise.all(files.map(file => content(file, "/download")));
    assert.deepEqual(results.map(item => item.status), [200, 403, 200]);
    assert.equal(await results[0].text(), "left.txt");
    assert.equal((await results[1].json()).message, "暂不可下载");
    assert.equal(await results[2].text(), "right.txt");
    for (const suffix of ["/content?download=1", "/content"]) assert.equal((await content(files[1], suffix)).status, 403);
    assert.equal((await logs(downloadHook)).length, 5);
    await policy("MANUAL");
    const pending = await upload("manual.txt");
    assert.equal(pending.reviewStatus, "PENDING");
    assert.equal((await logs(uploadHook)).length, 4);
    await review(pending.moderationId, "FILE", "PASS");
    await until(async () => (await logs(uploadHook)).length === 5);
    await review(pending.moderationId, "FILE", "HIDE");
    await review(pending.moderationId, "FILE", "PASS");
    await pause(800);
    const records = await logs(uploadHook);
    assert.equal(records.length, 5);
    assert(records.every(run => run.info.userId === member.user.id && run.info.status === "SUCCESS"));
    assert.deepEqual(records.map(run => run.info.logs[0]).sort(), [...files, image, pending].map(file => file.id).sort());
    console.log("PASS E17/E18 首次公开、重试、恢复、预览、分段读取、三份文件分别下载和拒绝");
  }
  const channel = (await api(root + "/channels", { token })).find(row => row.kind === "TEXT");
  const beforeSend = await enable("BEFORE_MESSAGE_SEND", 'if (message.text === "拒绝") return false');
  const afterSend = await enable("AFTER_MESSAGE_SEND", 'console.log(channel.name, message.text)');
  const path = root + "/channels/" + channel.id + "/messages";
  await api(path, { token, data: { body: "拒绝" }, status: 403 });
  const send = () => api(path, { token, data: { body: "你好", clientRequestId: "channel-" + tag } });
  const [msg, retry] = await Promise.all([send(), send()]);
  assert.equal(retry.id, msg.id);
  await api(path, { token, data: { body: "其他", clientRequestId: "channel-" + tag }, status: 409 });
  await api(path + "/" + msg.id, { token, method: "PATCH", data: { body: "编辑" } });
  await api(path, { token });
  assert.equal((await logs(beforeSend)).length, 2);
  assert.equal((await logs(afterSend)).length, 1);
  assert.equal((await logs(afterSend))[0].info.status, "SUCCESS");
  console.log("PASS E15/E16 消息拒绝、重复请求、发送与编辑");
  for (let i = 1; i < 8; i++) await enable("AFTER_MEMBER_JOIN", "console.log(event.type)");
  const ninth = await hook("AFTER_MEMBER_JOIN", "console.log(event.type)");
  await patch(ninth, { enabled: true }, 409);
  console.log("PASS 第9条启用被拒绝");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
