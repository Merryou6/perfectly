// Runs only against a disposable loopback deployment seeded with the standard demo accounts.
import assert from "node:assert/strict";
const endpoint = new URL(process.env.PERFECTLY_LIVE_API ?? "http://127.0.0.1:13300/api/v1/");
if (endpoint.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)) {
  throw new Error("This smoke writes disposable demo posts; use an isolated loopback deployment.");
}
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes") throw new Error("Confirm a disposable seeded test database with PERFECTLY_LIVE_DISPOSABLE=yes.");
if (!endpoint.pathname.endsWith("/")) endpoint.pathname += "/";
async function call(path, { token, data, method = data === undefined ? "GET" : "POST", status } = {}) {
  const response = await fetch(new URL(path, endpoint), {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
  });
  const payload = await response.json();
  if (status !== undefined) { assert.equal(response.status, status, `${method} ${path}: ${payload.message}`); return payload; }
  assert(response.ok && payload.code === 0, `${method} ${path}: ${response.status} ${payload.message}`);
  return payload.data;
}
const login = (username) => call("auth/login", { data: { username, password: "demo12345" } });
const [demo, momo, directory] = await Promise.all([login("demo"), login("momo"), call("communities")]);
const community = directory.items.find(({ slug }) => slug === "city-walk") ?? directory.items[0];
assert(community);
const communityDetail = await call(`communities/${community.id}`);
async function create(postType, special) {
  const section = communityDetail.sections.find(({ postingRules }) =>
    (!postingRules?.allowedTypes || postingRules.allowedTypes.includes(postType)) &&
    !postingRules?.requiredFields?.some((field) => ["tags", "attachments"].includes(field)));
  assert(section, `No seeded section accepts ${postType}`);
  return await call("posts", { token: demo.token, data: {
    communityId: community.id, sectionId: section.id, postType,
    title: `联调验证 ${postType} ${Date.now()}`, body: "隔离环境里的互动联调数据", special,
  } });
}
const route = (post, suffix = "") => `posts/${post.id}/special${suffix}`;
const poll = await create("POLL", { topic: "下一期主题", options: ["甲", "乙"], allowChange: false, resultsVisibility: "AFTER_PARTICIPATION" });
assert.equal((await call(route(poll))).statistics, null);
assert.equal((await call(route(poll))).resultsVisibility, "AFTER_PARTICIPATION");
let response = await call(route(poll, "/participate"), { token: momo.token, data: { value: [1], includeComment: true } });
assert.equal(response.activity.statistics.options[0].count, 1);
assert.equal(response.comment.status, "PUBLISHED");
assert.equal(response.comment.body, "已选择 甲");
assert.equal((await call(route(poll))).statistics, null);
await call(route(poll, "/participate"), { token: momo.token, data: { value: [2] }, status: 409 });
assert.equal((await call(route(poll, "/resolve"), { token: demo.token, data: {} })).status, "CLOSED");
assert.equal((await call(route(poll))).statistics.options[0].count, 1);
console.log("PASS poll: participation privacy, optional comment, immutable vote and close");

const score = await create("RATING", { topic: "主题评分", options: ["甲", "乙"], min: 1, max: 5, allowChange: false });
response = await call(route(score, "/participate"), { token: momo.token, data: { value: { 1: 5 } } });
assert.equal(response.activity.statistics.options[0].average, 5);
assert.equal(response.comment, null);
await call(route(score, "/participate"), { token: momo.token, data: { value: { 1: 4 } }, status: 409 });
response = await call(route(score, "/participate"), { token: momo.token, data: { value: { 2: 3 } } });
assert.deepEqual(response.activity.myEntry, { 1: 5, 2: 3 });
console.log("PASS multi-object scores: additional targets allowed, prior scores locked");

const qa = await create("QNA", { topic: "如何验收", allowChange: false });
const a1 = await call(`posts/${qa.id}/comments`, { token: momo.token, data: { body: "第一个回答" } });
const a2 = await call(`posts/${qa.id}/comments`, { token: momo.token, data: { body: "第二个回答" } });
await call(route(qa, "/resolve"), { token: momo.token, data: { commentId: a1.id }, status: 403 });
assert.equal((await call(route(qa, "/resolve"), { token: demo.token, data: { commentId: a1.id } })).result.commentId, a1.id);
await call(route(qa, "/resolve"), { token: demo.token, data: { commentId: a2.id }, status: 409 });
assert((await call(`posts/${qa.id}/discussion`)).items.some(({ id, accepted }) => id === a1.id && accepted));
console.log("PASS Q&A: only the author can accept, visible accepted mark and policy-protected replacement");

const until = new Date(Date.now() + 8000).toISOString();
const raffle = await create("LOTTERY", { prize: "测试纪念卡", winnerCount: 1, endsAt: until });
const prediction = await create("PREDICTION", { topic: "哪一个会获选", options: ["甲", "乙"],
  startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: until, allowChange: true, resultsVisibility: "AFTER_CLOSE" });
await call(route(raffle, "/resolve"), { token: demo.token, data: {}, status: 409 });
assert.equal((await call(route(raffle, "/participate"), { token: momo.token, data: { value: true } })).activity.statistics.participants, 1);
assert.equal((await call(route(raffle, "/participate"), { token: momo.token, data: { value: true } })).activity.statistics.participants, 1);
await call(route(prediction, "/resolve"), { token: demo.token, data: { optionId: 1 }, status: 409 });
await call(route(prediction, "/participate"), { token: momo.token, data: { value: [1] } });
assert.deepEqual((await call(route(prediction, "/participate"), { token: momo.token, data: { value: [2] } })).activity.myEntry, [2]);
assert.equal((await call(route(prediction))).statistics, null);
await new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(until) - Date.now() + 200)));
const drawn = await call(route(raffle, "/resolve"), { token: demo.token, data: {} });
assert.equal(drawn.result.participantCount, 1);
assert.equal(drawn.result.winners.length, 1);
assert.equal((await call(route(raffle))).winnerProfiles[0].id, momo.user.id);
await call(route(raffle, "/resolve"), { token: demo.token, data: {}, status: 409 });
const notifications = await call("notifications?pageSize=50", { token: momo.token });
assert(notifications.items.some(({ kind, data }) => kind === "LOTTERY_RESULT" && data.postId === raffle.id && data.won === true));
assert.equal((await call(route(prediction))).statistics.options[1].count, 1);
await call(route(prediction, "/participate"), { token: momo.token, data: { value: [1] }, status: 409 });
assert.equal((await call(route(prediction, "/resolve"), { token: demo.token, data: { optionId: 2 } })).result.optionId, 2);
console.log("PASS lottery and prediction: deadline gates, idempotent entry, winner notification, hidden totals and result");
