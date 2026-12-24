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
const communityDetail = await call(`communities/${community.id}`, { token: demo.token });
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
assert.equal((await call(route(poll), { token: demo.token })).statistics, null);
assert.equal((await call(route(poll), { token: demo.token })).resultsVisibility, "AFTER_PARTICIPATION");
let response = await call(route(poll, "/participate"), { token: momo.token, data: { value: [1], includeComment: true } });
assert.equal(response.activity.statistics.options[0].count, 1);
assert.equal(response.comment.status, "PUBLISHED");
assert.equal(response.comment.body, "已选择 甲");
assert.equal((await call(route(poll), { token: demo.token })).statistics, null);
await call(route(poll, "/participate"), { token: momo.token, data: { value: [2] }, status: 409 });
assert.equal((await call(route(poll, "/resolve"), { token: demo.token, data: {} })).status, "CLOSED");
assert.equal((await call(route(poll), { token: demo.token })).statistics.options[0].count, 1);
console.log("PASS poll: participation privacy, optional comment, immutable vote and close");

const score = await create("RATING", { topic: "主题评分", options: ["甲", "乙"], allowChange: false });
await call(route(score, "/participate"), { token: momo.token, data: { value: { 1: 5 } }, status: 400 });
response = await call(route(score, "/participate"), { token: momo.token, data: { value: { 1: 10 } } });
assert.equal(response.activity.statistics.options[0].average, 10);
assert.equal(response.comment, null);
await call(route(score, "/participate"), { token: momo.token, data: { value: { 1: 8 } }, status: 409 });
response = await call(route(score, "/participate"), { token: momo.token, data: { value: { 2: 6 } } });
assert.deepEqual(response.activity.myEntry, { 1: 10, 2: 6 });
const scoreCommentRoute = `posts/${score.id}/comments`;
const scoreCommentData = { body: "更喜欢第一条路线", score: { targetId: 1, score: 10 } };
await call(scoreCommentRoute, { token: demo.token, data: scoreCommentData, status: 409 });
await call(scoreCommentRoute, { token: momo.token, data: { ...scoreCommentData, score: { targetId: 1, score: 8 } }, status: 409 });
const attached = await call(scoreCommentRoute, { token: momo.token, data: scoreCommentData });
assert.deepEqual(attached.score, scoreCommentData.score);
assert.equal((await call(scoreCommentRoute, { token: momo.token, data: scoreCommentData })).id, attached.id);
const standalone = await call(scoreCommentRoute, { token: momo.token, data: { body: "这是普通评论" } });
assert.equal(standalone.score, undefined);
const discussion = await call(`posts/${score.id}/discussion`, { token: demo.token });
assert.deepEqual(discussion.items.find(({ id }) => id === attached.id).score, scoreCommentData.score);
assert.deepEqual((await call(route(score, "/me"), { token: momo.token })).commentedScores, [scoreCommentData.score]);
const scoreList = await call(`posts?communityId=${community.id}`, { token: demo.token });
assert.deepEqual(scoreList.items.find(({ id }) => id === score.id).scorePreview, { participants: 1, targets: [
  { id: 1, label: "甲", count: 1, average: 10 }, { id: 2, label: "乙", count: 1, average: 6 },
] });
console.log("PASS multi-object scores: independently saved scores, attached and ordinary comments, list summary");

const qa = await create("QNA", { topic: "如何验收", allowChange: false });
const a1 = await call(`posts/${qa.id}/comments`, { token: momo.token, data: { body: "第一个回答" } });
const a2 = await call(`posts/${qa.id}/comments`, { token: momo.token, data: { body: "第二个回答" } });
await call(route(qa, "/resolve"), { token: momo.token, data: { commentId: a1.id }, status: 403 });
assert.equal((await call(route(qa, "/resolve"), { token: demo.token, data: { commentId: a1.id } })).result.commentId, a1.id);
await call(route(qa, "/resolve"), { token: demo.token, data: { commentId: a2.id }, status: 409 });
assert((await call(`posts/${qa.id}/discussion`, { token: demo.token })).items.some(({ id, accepted }) => id === a1.id && accepted));
console.log("PASS Q&A: only the author can accept, visible accepted mark and policy-protected replacement");

const until = new Date(Date.now() + 8000).toISOString();
const raffle = await create("LOTTERY", { prize: "测试纪念卡", winnerCount: 1, endsAt: until });
const prediction = await create("PREDICTION", { topic: "哪一个会获选", options: ["甲", "乙"],
  startsAt: new Date(Date.now() - 1000).toISOString(), endsAt: until, allowChange: true, resultsVisibility: "AFTER_CLOSE" });
await call(route(raffle, "/resolve"), { token: demo.token, data: {}, status: 409 });
assert.equal((await call(route(raffle, "/participate"), { token: momo.token, data: { value: true } })).activity.statistics.participants, 1);
assert.equal((await call(route(raffle, "/participate"), { token: momo.token, data: { value: true } })).activity.statistics.participants, 1);
await call(route(prediction, "/resolve"), { token: demo.token, data: { optionId: 1 }, status: 409 });
const predictionComments = `posts/${prediction.id}/comments`;
const predictionCommentData = { body: "我看好这条路线", predictionOptionId: 1 };
await call(predictionComments, { token: momo.token, data: predictionCommentData, status: 409 });
await call(route(prediction, "/participate"), { token: momo.token, data: { value: [1] } });
const predictionComment = await call(predictionComments, { token: momo.token, data: predictionCommentData });
assert.deepEqual(predictionComment.prediction, { optionId: 1, label: "甲" });
await call(predictionComments, { token: momo.token, data: { ...predictionCommentData, parentId: predictionComment.id }, status: 400 });
const ordinaryPredictionComment = await call(predictionComments, { token: momo.token, data: { body: "竞猜帖的普通评论" } });
assert.equal(ordinaryPredictionComment.prediction, undefined);
assert.deepEqual((await call(route(prediction, "/participate"), { token: momo.token, data: { value: [2] } })).activity.myEntry, [2]);
await call(predictionComments, { token: momo.token, data: predictionCommentData, status: 409 });
const editedPredictionComment = await call(`comments/${predictionComment.id}`, { token: momo.token, method: "PATCH", data: { body: "补充我的理由" } });
assert.deepEqual(editedPredictionComment.prediction, predictionComment.prediction);
const predictionDiscussion = await call(`posts/${prediction.id}/discussion`, { token: demo.token });
assert.deepEqual(predictionDiscussion.items.find(({ id }) => id === predictionComment.id).prediction, predictionComment.prediction);
assert.equal((await call(route(prediction), { token: demo.token })).statistics, null);
await new Promise((resolve) => setTimeout(resolve, Math.max(0, Date.parse(until) - Date.now() + 200)));
const drawn = await call(route(raffle, "/resolve"), { token: demo.token, data: {} });
assert.equal(drawn.result.participantCount, 1);
assert.equal(drawn.result.winners.length, 1);
assert.equal((await call(route(raffle), { token: demo.token })).winnerProfiles[0].id, momo.user.id);
await call(route(raffle, "/resolve"), { token: demo.token, data: {}, status: 409 });
const notifications = await call("notifications?pageSize=50", { token: momo.token });
assert(notifications.items.some(({ kind, data }) => kind === "LOTTERY_RESULT" && data.postId === raffle.id && data.won === true));
assert.equal((await call(route(prediction), { token: demo.token })).statistics.options[1].count, 1);
await call(route(prediction, "/participate"), { token: momo.token, data: { value: [1] }, status: 409 });
assert.equal((await call(route(prediction, "/resolve"), { token: demo.token, data: { optionId: 2 } })).result.optionId, 2);
const afterClose = await call(predictionComments, { token: momo.token, data: { body: "截止后补充理由", predictionOptionId: 2 } });
assert.deepEqual(afterClose.prediction, { optionId: 2, label: "乙" });
console.log("PASS lottery and prediction: deadline gates, idempotent entry, winner notification, hidden totals and result");
console.log("PASS prediction comments: own saved option, root-only, ordinary comments, snapshot after edits and new choice, closed activity");
