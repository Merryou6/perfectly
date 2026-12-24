import assert from "node:assert/strict";

const endpoint = new URL(process.env.PERFECTLY_LIVE_API ?? "http://127.0.0.1:13300/api/v1/");
if (endpoint.hostname !== "127.0.0.1" || endpoint.protocol !== "http:" || process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes"
    || process.env.PERFECTLY_MODEL_FIXTURE !== "1") throw new Error("Use the disposable local model fixture and acceptance database.");
if (!endpoint.pathname.endsWith("/")) endpoint.pathname += "/";
async function api(path, { token, data, method = data ? "POST" : "GET", status } = {}) {
  const response = await fetch(new URL(path, endpoint), {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (status) { const error = await response.json(); assert.equal(response.status, status, error.message); return error; }
  const payload = await response.json();
  assert.equal(payload.code, 0, method + " " + path + ": " + payload.message);
  return payload.data;
}
assert.equal((await api("health")).disposableAcceptanceDatabase, true);
const owner = (await api("auth/login", { data: { username: "momo", password: "demo12345" } })).token;
const { token: demo, user: actor } = await api("auth/login", { data: { username: "demo", password: "demo12345" } });
const { id } = (await api("communities")).items.find(({ slug }) => slug === "city-walk");
const detail = await api(`communities/${id}`, { token: demo });
const section = detail.sections.find(({ name }) => name === "日常") ?? detail.sections[0];
const policy = `communities/${id}/moderation`;
const session = Date.now();
const setPolicy = (onFailure, lowRisk = "PASS", mediumRisk = "PENDING") => api(policy, { token: owner, method: "PUT", data: { aiEnabled: true, lowRisk, mediumRisk, onFailure } });
const post = (body, status) => api("posts", { token: demo, data: { communityId: id, sectionId: section.id, title: `模型协议联调 ${session}`, body }, status });
const previous = await api(policy, { token: owner });
try {
  await setPolicy("PENDING");
  const low = await post("fixture-low-risk");
  assert.equal(low.status, "PUBLISHED");
  assert.equal((await api(`moderation/${low.id}/ai-review?targetType=POST`, { token: owner })).riskLevel, "LOW");
  await api(`moderation/${low.id}/ai-review?targetType=POST`, { token: demo, status: 403 });
  const medium = await post("fixture-medium-risk");
  assert.equal(medium.status, "PENDING");
  await setPolicy("PENDING", "PENDING", "PASS");
  assert.equal((await post("fixture-medium-risk")).status, "PUBLISHED");
  assert.equal((await post("fixture-low-review")).status, "PENDING");
  assert.equal((await api(`posts/${low.id}`, { token: demo })).status, "PUBLISHED", "policy changes do not rewrite prior posts");
  const high = await post("fixture-high-risk");
  assert.equal(high.status, "PENDING");
  await api(`posts/${high.id}`, { status: 404 });
  const detected = await api(`moderation/${high.id}/ai-review?targetType=POST`, { token: owner });
  assert.equal(detected.riskLevel, "HIGH");
  assert.equal(detected.modelName, "fixture-moderation");
  assert.equal(detected.modelVersion, "fixture-moderation-v1");
  const hookRoot = `communities/${id}/hooks`;
  const announcement = `审核后才发布公告 ${session}`;
  const rule = await api(hookRoot, { token: owner, data: { name: `审核触发联调 ${session}`, event: "AFTER_POST_PUBLISH",
    script: `if (post.id === ${high.id}) community.publishAnnouncement(${JSON.stringify(announcement)})`,
  } });
  const active = await api(`hooks/${rule.id}`, { method: "PATCH", token: owner, data: { enabled: true, version: rule.version } });
  try {
    assert(!(await api(`communities/${id}/announcements`, { token: demo })).items.some(({ text }) => text === announcement));
    await api(`moderation/${high.id}/review`, { token: owner, data: { targetType: "POST", verdict: "PASS", reason: "隔离联调人工批准" } });
    for (let i = 0; i < 25; i++) {
      if ((await api(`communities/${id}/announcements`, { token: demo })).items.some(({ text }) => text === announcement)) break;
      await new Promise((done) => setTimeout(done, 100));
    }
    assert((await api(`communities/${id}/announcements`, { token: demo })).items.some(({ text }) => text === announcement));
  } finally {
    const stopped = await api(`hooks/${rule.id}`, { method: "PATCH", token: owner, data: { enabled: false, version: active.version } });
    await api(`hooks/${rule.id}?version=${stopped.version}`, { token: owner, method: "DELETE" });
  }
  const fallback = await post("fixture-invalid");
  assert.equal(fallback.status, "PENDING");
  assert.equal((await api(`moderation/${fallback.id}/ai-review?targetType=POST`, { token: owner })).status, "INVALID_OUTPUT");
  await setPolicy("BLOCK");
  await post("fixture-unavailable", 400);
  await setPolicy("PASS");
  assert.equal((await post("fixture-unavailable")).status, "PUBLISHED");
  console.log("PASS configured AI protocol: low published/high hidden, invalid JSON pending, upstream failure obeys BLOCK/PASS");
  const wordScope = `?communityId=${id}`;
  const term = "release-revise-" + session;
  const pollInput = {
    communityId: id, sectionId: section.id, title: `活动审核联调 ${session}`, body: "隔离环境的正常活动内容",
    postType: "POLL", special: { topic: "演示投票", options: ["甲", "乙"] },
  };
  const poll = await api("posts", { token: demo, data: pollInput });
  assert.equal(poll.status, "PUBLISHED");
  const word = await api("sensitive-words" + wordScope, { token: owner, data: { word: term, action: "REVISE" } });
  assert.equal(word.action, "REVISE");
  try {
    await api("sensitive-words" + wordScope, { token: demo, status: 403 });
    const rejected = await post(term, 400);
    assert.equal(rejected.message, "请调整文字表述后重新提交");
    assert(!JSON.stringify(rejected).includes(term));
    const optionRule = { ...pollInput.special, options: ["甲", term] };
    const newPoll = await api("posts", { token: demo, data: { ...pollInput, special: optionRule }, status: 400 });
    assert.equal(newPoll.message, rejected.message);
    const editedPoll = await api(`posts/${poll.id}`, { token: demo, method: "PATCH", data: { special: optionRule }, status: 400 });
    assert.equal(editedPoll.message, rejected.message);
    const history = await api(`communities/${id}/moderation/blocked?pageSize=5`, { token: owner });
    assert(history.items.some((item) => item.verdict === "REVISE"));
    await api(`posts/${low.id}/comments`, { token: demo, data: { body: term }, status: 400 });
    const directory = await api(`communities/${id}/channel-directory`, { token: owner });
    const channel = await api(`communities/${id}/channels`, { token: owner, data: { groupId: directory.groups[0].id, memberOnly: true, name: "文本规则测试 " + session, kind: "TEXT" } });
    // The content policy applies to posts and comments. Text channels publish immediately and support subsequent review.
    const messages = `communities/${id}/channels/${channel.id}/messages`;
    const sent = await api(messages, { token: demo, data: { body: term } });
    assert.equal(sent.status, "PUBLISHED");
    assert.equal((await api(messages, { token: owner })).items[0].id, sent.id);
    const record = await api(`moderation/${sent.id}?targetType=CHANNEL_MESSAGE`, { token: owner });
    assert.equal(record.records[0].source, "RULE");
    assert.equal(record.records[0].result, "PASS");
    await api(messages + "/" + sent.id + "/remove", { token: owner, data: { reason: "频道消息事后处置" } });
    assert.equal((await api(messages, { token: demo })).total, 0);
    await api("sensitive-words/" + word.id + wordScope, { token: owner, method: "PATCH", data: { active: false } });
    assert.equal((await post(term)).status, "PUBLISHED");
  } finally {
    await api("sensitive-words/" + word.id + wordScope, { token: owner, method: "DELETE" });
  }
  console.log("PASS configured review levels apply only to new content, private model traces, scoped revise for post/comment and live channel moderation");
  const route = `communities/${id}/hooks`;
  const count = (await api(route, { token: owner })).length;
  const draft = await api(route + "/generate", { token: owner, data: { event: "AFTER_POST_PUBLISH", prompt: "每次发帖发一条公告" } });
  assert.match(draft.script, /publishAnnouncement/);
  assert.equal((await api(route, { token: owner })).length, count);
  console.log("PASS AI hook draft without persistence");
  const field = await api(`communities/${id}/custom-fields`, { token: owner, data: {
    name: `回调积分 ${session}`, key: `qa_${session}`, kind: "NUMBER", defaultValue: 5, public: true, memberEditable: true, hookEditable: true,
  } });
  const account = () => api(`communities/${id}/profiles/${actor.id}/fields`, { token: demo }).then(
    ({ fields }) => fields.find(({ id }) => id === field.id).value);
  const startHook = async (event, script) => {
    const created = await api(route, { token: owner, data: { event, name: `审计脚本 ${session}`, script } });
    return api(`hooks/${created.id}`, { token: owner, method: "PATCH", data: { enabled: true, version: created.version } });
  };
  const retireHook = async (hook) => {
    const stopped = await api(`hooks/${hook.id}`, { token: owner, method: "PATCH", data: { enabled: false, version: hook.version } });
    await api(`hooks/${hook.id}?version=${stopped.version}`, { token: owner, method: "DELETE" });
  };
  const increment = await startHook("AFTER_POST_VIEW", `if(post.id === ${low.id} && user.id === ${actor.id}) user.fields.${field.key} += 2`);
  try {
    assert.equal(await account(), 5);
    await api(`posts/${low.id}`, { status: 403 }); // a guest must not mutate a member's account
    assert.equal(await account(), 5);
    await api(`posts/${low.id}`, { token: demo });
    for (let i = 0; i < 25 && await account() !== 7; i++) await new Promise((done) => setTimeout(done, 100));
    assert.equal(await account(), 7);
  } finally { await retireHook(increment); }
  const deny = await startHook("BEFORE_POST_VIEW", `if(post.id === ${low.id}) return false`);
  try { await api(`posts/${low.id}`, { token: demo, status: 403 }); } finally { await retireHook(deny); }
  assert.equal((await api(`posts/${low.id}`, { token: demo })).status, "PUBLISHED");
  console.log("PASS live hook can change an allowed member field, guest does not write, and before-view denial is reversible");
  const notifiedPost = await post("通知失效验收用帖");
  await api(`posts/${notifiedPost.id}/comments`, { token: owner, data: { body: "验证通知入口" } });
  const notice = (await api("notifications?pageSize=40", { token: demo })).items.find(({ data, kind }) =>
    kind === "NEW_COMMENT" && data?.postId === notifiedPost.id);
  assert(notice);
  await api(`notifications/${notice.id}`, { token: owner, status: 404 });
  await api(`posts/${notifiedPost.id}`, { token: demo, method: "DELETE" });
  const expired = (await api(`notifications/${notice.id}`, { token: demo })).notification;
  assert.equal(expired.target, null);
  assert.equal(expired.targetAvailable, false);
  console.log("PASS notification privacy and deleted public targets");
  const memberEndpoint = `communities/${id}/members/${actor.id}`;
  const viewer = () => api(`communities/${id}/me`, { token: demo });
  assert.equal((await viewer()).posting.allowed, true);
  await api(memberEndpoint, { token: owner, method: "PATCH", data: { postingRestricted: true, reason: "测试编辑权限" } });
  try {
    const restricted = await viewer();
    assert.equal(restricted.membership.postingRestricted, true);
    assert.equal(restricted.posting.allowed, false);
    await api(`posts/${low.id}`, { token: demo, method: "PATCH", data: { body: "改稿权限校验" }, status: 403 });
  } finally {
    await api(memberEndpoint, { token: owner, method: "PATCH", data: { postingRestricted: false, reason: "结束测试" } });
  }
  assert.equal((await viewer()).posting.allowed, true);
  const first = await post("fixture-high-risk");
  assert.equal(first.status, "PENDING");
  const onceOnly = await startHook("AFTER_POST_PUBLISH", `if(post.id === ${first.id}) community.publishAnnouncement("改稿首次公开 ${session}")`);
  try {
    const edit = (body) => api(`posts/${first.id}`, { token: demo, method: "PATCH", data: { body } });
    assert.equal((await edit("调整后可以公开的测试稿")).status, "PUBLISHED");
    const events = async () => (await api(`hooks/${onceOnly.id}/runs`, { token: owner })).items.filter(({ info }) => info.status === "SUCCESS" && info.event === "AFTER_POST_PUBLISH");
    for (let i = 0; i < 25 && (await events()).length === 0; i++) await new Promise((done) => setTimeout(done, 100));
    assert.equal((await events()).length, 1);
    assert.equal((await edit("再修订，不重复作为首次发布")).status, "PUBLISHED");
    assert.equal((await events()).length, 1);
  } finally { await retireHook(onceOnly); }
  console.log("PASS review fixes: special post review, revise audit, edit permission, and first-publication hook");
} finally {
  await api(policy, { token: owner, method: "PUT", data: { mode: previous.mode, aiEnabled: previous.aiEnabled, lowRisk: previous.lowRisk, mediumRisk: previous.mediumRisk, onFailure: previous.onFailure } });
}
