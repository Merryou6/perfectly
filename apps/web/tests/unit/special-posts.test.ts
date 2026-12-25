import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AuthSession, Comment, LotteryState, PageResult, PollConfigInput, PollState, Post, ScoreConfigInput, ScoreState, SpecialParticipationResult,
} from "@perfectly/contracts";
import { createFixtures } from "../../src/mocks/fixtures";
import { createMockTransport } from "../../src/mocks/transport";
import { createRequest, type TransportRequest } from "../../src/services/transport";
import { initialSpecialDraft, lotteryInput, pollInput, predictionInput, qaInput, scoreInput } from "../../src/components/special-posts/DraftFields";

function setup() {
  const state = createFixtures();
  const mock = createMockTransport({ initialState: state });
  let token = "";
  const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
  const login = async (username: string) => {
    token = (await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password: "demo12345" } })).token;
  };
  const read = <T>(path: string) => request<T>({ path, auth: true });
  const write = <T>(method: TransportRequest["method"], path: string, data: object) => request<T>({ method, path, auth: true, data });
  return { state, login, read, write };
}

const content = { communityId: 1, sectionId: 1, title: "体验分享", body: "在此分享体验" };
const pollConfig: PollConfigInput = {
  topic: "选一条路线", options: ["清晨河岸", "城南长街"], mode: "SINGLE", resultsVisibility: "AFTER_PARTICIPATION",
  allowChange: true, closesAt: null,
};
const scoreConfig: ScoreConfigInput = {
  topic: "比较两条步道", targets: ["旧城线", "河堤线"], instructions: "关注步行条件",
  allowChange: false, closesAt: null,
};

test("poll validates configuration and scope, keeps one vote and reuses the comment transaction", async () => {
  const { state, login, read, write } = setup();
  await login("demo");
  const input = { ...content, postType: "POLL", typeConfig: pollConfig };
  state.communities[0].sections[1].postingRules!.allowedTypes = ["NORMAL"];
  await assert.rejects(write("POST", "/posts", { ...input, sectionId: 2 }), { statusCode: 422 });
  await assert.rejects(write("POST", "/posts", { ...input, typeConfig: { ...pollConfig, options: ["一项"] } }), { statusCode: 400 });
  await assert.rejects(write("POST", "/posts", { ...input, typeConfig: { ...pollConfig, options: ["同一项", "同一项 "] } }), { statusCode: 400 });
  const post = await write<Post>("POST", "/posts", input);
  assert.equal((await read<Post>(`/posts/${post.id}`)).typeConfig?.topic, pollConfig.topic);
  const path = `/posts/${post.id}/poll`;
  const comments = `/posts/${post.id}/comments`;
  assert.equal((await read<PollState>(path)).summary, null);
  await assert.rejects(write("POST", path, { optionIds: [1, 2], alsoComment: false }), { statusCode: 400 });
  const vote = (optionIds: number[], alsoComment: boolean) => write<SpecialParticipationResult<PollState>>("POST", path, { optionIds, alsoComment });
  assert.equal((await vote([1], false)).state.summary?.voters, 1);
  assert.equal((await read<PageResult<Comment>>(comments)).total, 0);
  state.interactionRules![post.id] = { commentsClosed: true };
  await assert.rejects(vote([2], true), { statusCode: 403 });
  assert.deepEqual((await read<PollState>(path)).myOptionIds, [1]);
  delete state.interactionRules![post.id];
  const changed = await vote([2], true);
  assert.equal(changed.state.summary?.voters, 1);
  assert.equal(changed.state.summary?.options.find(({ optionId }) => optionId === 2)?.votes, 1);
  assert.equal(changed.comment?.comment?.body, "投票：城南长街");
  assert.equal((await vote([2], true)).comment, null);
  assert.equal((await read<PageResult<Comment>>(comments)).total, 1);
  await login("momo");
  assert.equal((await read<PollState>(path)).summary, null);
  const record = state.specialPosts![post.id];
  record.typeConfig.closesAt = new Date(Date.now() - 5000).toISOString();
  assert.equal((await read<PollState>(path)).summary?.voters, 1);
  await assert.rejects(vote([1], false), { statusCode: 409 });
});

test("score validates a batch before writing and keeps independent partial records", async () => {
  const { state, login, read, write } = setup();
  await login("demo");
  const post = await write<Post>("POST", "/posts", { ...content, postType: "SCORE", typeConfig: scoreConfig });
  const path = `/posts/${post.id}/score`;
  const rate = (scores: { targetId: number; score: number }[], alsoComment: boolean) =>
    write<SpecialParticipationResult<ScoreState>>("POST", path, { scores, alsoComment });
  for (const invalidScore of [0, 3, 12]) {
    await assert.rejects(rate([{ targetId: 1, score: invalidScore }], false), { statusCode: 400 });
  }
  await rate([{ targetId: 1, score: 2 }], false);
  assert.equal((await read<ScoreState>(path)).summary.targets[1].average, null);
  await assert.rejects(rate([{ targetId: 1, score: 4 }, { targetId: 2, score: 6 }], false), { statusCode: 409 });
  assert.deepEqual((await read<ScoreState>(path)).myScores, [{ targetId: 1, score: 2 }]);
  assert.equal((await rate([{ targetId: 2, score: 8 }], true)).comment?.comment?.body, "打分：河堤线 8 分");
  assert.equal((await rate([{ targetId: 2, score: 8 }], true)).comment, null);
  await login("momo");
  const result = await rate([{ targetId: 1, score: 6 }], false);
  assert.equal(result.state.summary.participants, 2);
  assert.equal(result.state.summary.targets[0].average, 4);
  assert.deepEqual(result.state.summary.targets[0].distribution, [{ score: 2, count: 1 }, { score: 6, count: 1 }]);
  const saved = state.specialPosts![post.id];
  saved.typeConfig.allowChange = true;
  await rate([{ targetId: 1, score: 8 }], false);
  const changed = await read<ScoreState>(path);
  assert.equal(changed.summary.targets[0].count, 2);
  assert.equal(changed.summary.targets[0].average, 5);
  saved.typeConfig.closesAt = new Date(Date.now() - 5000).toISOString();
  await assert.rejects(rate([{ targetId: 2, score: 6 }], false), { statusCode: 409 });
});

test("prediction accepts older creation payloads and validates its time window", async () => {
  const { login, write } = setup();
  await login("demo");
  const typeConfig = { topic: "开放时间", options: ["今天", "明天"], resultsVisibility: "ALWAYS",
    allowChange: false, closesAt: new Date(Date.now() + 60_000).toISOString() };
  const input = { ...content, postType: "PREDICTION", typeConfig };
  const post = await write<Post>("POST", "/posts", input);
  await write("POST", `/posts/${post.id}/prediction`, { optionId: 1 });
  const opensAt = new Date(Date.now() - 60_000).toISOString();
  await write("POST", "/posts", { ...input, typeConfig: { ...typeConfig, opensAt } });
  await assert.rejects(write("POST", "/posts", { ...input, typeConfig: { ...typeConfig, opensAt: typeConfig.closesAt } }),
    { statusCode: 400 });
  await assert.rejects(write("POST", "/posts", { ...input, typeConfig: { ...typeConfig, closesAt: null } }),
    { statusCode: 400, message: "请填写竞猜截止时间" });
  await write("POST", "/posts", { ...content, postType: "QA",
    typeConfig: { topic: "从哪站下车", closesAt: null, allowChange: false, answerMode: "SINGLE" } });
});

test("draft serializers require deadlines for prediction and lottery while allowing blank deadlines for poll, score and qa", () => {
  const base = { ...initialSpecialDraft(2), topic: "活动主题", items: ["甲", "乙"] };
  const target = new Date(Date.now() + 3600_000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const future = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
  assert.equal(pollInput(base).typeConfig.closesAt, null);
  assert.equal(scoreInput(base).typeConfig.closesAt, null);
  assert.equal(qaInput(base).typeConfig.closesAt, null);
  assert.throws(() => predictionInput(base), { message: "请填写竞猜截止时间" });
  const prediction = predictionInput({ ...base, closesAt: future });
  assert.equal(prediction.postType, "PREDICTION");
  assert.equal(prediction.typeConfig.opensAt, null);
  assert.ok(prediction.typeConfig.closesAt);
  assert.throws(() => lotteryInput({ ...base, prize: "手册" }), { message: "请填写抽奖报名截止时间" });
  const lottery = lotteryInput({ ...base, prize: "手册", closesAt: future, eligibility: "   " });
  assert.equal(lottery.postType, "LOTTERY");
  assert.equal("eligibility" in lottery.typeConfig, false);
});

test("lottery results and notifications belong to entrants and cancelled activities reject entries", async () => {
  const { state, login, read, write } = setup();
  await login("demo");
  const lottery = await write<Post>("POST", "/posts", { ...content, postType: "LOTTERY",
    typeConfig: { topic: "手册", prize: "路线手册", winnerCount: 1, minParticipants: 1,
      allowChange: false, closesAt: new Date(Date.now() + 60_000).toISOString() } });
  await assert.rejects(write("POST", "/posts", { ...content, postType: "LOTTERY",
    typeConfig: { topic: "手册", prize: "路线手册", winnerCount: 1, minParticipants: 1, eligibility: "登录用户",
      allowChange: false, closesAt: null } }), { statusCode: 400, message: "请填写抽奖报名截止时间" });
  const path = `/posts/${lottery.id}/lottery`;
  await write("POST", path, {});
  await write("POST", path, {});
  assert.equal((await read<LotteryState>(path)).participantCount, 1);
  await login("momo");
  await write("POST", path, {});
  (state.lotteryOutcomes ??= {})[lottery.id] = { outcome: "CANCELLED", winners: [], resultAt: new Date().toISOString() };
  await login("admin");
  await write("POST", "/communities/1/join", {});
  await assert.rejects(write("POST", path, {}), { statusCode: 409 });
  assert.equal((await read<LotteryState>(path)).participantCount, 2);
  delete state.lotteryOutcomes[lottery.id];
  state.specialPosts![lottery.id].typeConfig.closesAt = new Date(Date.now() - 1000).toISOString();
  await login("demo");
  const result = await write<LotteryState>("POST", path + "/draw", {});
  assert.equal(result.winners.length, 1);
  await write("POST", path + "/draw", {});
  const notices = state.notifications!.filter(n => n.kind === "LOTTERY_RESULT" && n.target?.type === "POST" && n.target.postId === lottery.id);
  assert.deepEqual(notices.map(n => n.userId).sort(), [...state.lotteryParticipants![lottery.id]].sort());
  await login("admin");
  assert.equal((await read<LotteryState>(path)).myResult, null);
});
