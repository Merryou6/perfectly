import type {
  AcceptQaAnswerInput, CreateCommentInput, CreatePostInput, InteractionPermission, LotteryConfig, LotteryState,
  PollConfig, PollState, Post, PredictionConfig, PredictionState, PublishPredictionResultInput, QaAnswer, QaState,
  ScoreConfig, ScoreState, ScoreValue, SpecialParticipationResult, SpecialPostConfig, SpecialPostType, SubmitLotteryInput,
  SubmitPollInput, SubmitPredictionInput, SubmitQaAnswerInput, SubmitScoreInput, User,
} from "@perfectly/contracts";
import { fields, requiredText } from "./admin-support";
import type { MockState } from "./fixtures";
import { commentPermission, createDiscussionComment, threadRestriction, viewer } from "./interactions";
import { inputText, MockError, positiveInt, publicPost, sessionAccount, type MockContext, type MockRoute } from "./router";
import { notify } from "./notification-events";

function checkFields(config: object, allowed: readonly string[]) {
  if (!config || typeof config !== "object" || Array.isArray(config) ||
      Object.keys(config).length !== allowed.length || !allowed.every((key) => Object.prototype.hasOwnProperty.call(config, key))) {
    throw new MockError(400, "帖子类型配置格式无效");
  }
}

export function specialConfigText(special: SpecialPostConfig | undefined) {
  if (special?.postType === "POLL") return [special.typeConfig.topic, ...special.typeConfig.options.map(({ label }) => label)];
  if (special?.postType === "SCORE") return [special.typeConfig.topic, special.typeConfig.instructions,
    ...special.typeConfig.targets.map(({ label }) => label)];
  if (special?.postType === "QA") return [special.typeConfig.topic];
  if (special?.postType === "PREDICTION") return [special.typeConfig.topic, ...special.typeConfig.options.map(({ label }) => label)];
  if (special?.postType === "LOTTERY") return [special.typeConfig.topic, special.typeConfig.prize, special.typeConfig.eligibility ?? ""];
  return [];
}

function entries(values: unknown, minimum: number, label: string) {
  if (!Array.isArray(values) || values.length < minimum || values.length > 12) {
    throw new MockError(400, `${label}需要填写 ${minimum} 至 12 项`);
  }
  const labels = values.map((value) => requiredText(value, 60, label));
  if (new Set(labels).size !== labels.length) throw new MockError(400, `${label}不能重复`);
  return labels.map((label, index) => ({ id: index + 1, label }));
}

function validateTime(raw: unknown, label: "开始时间" | "截止时间") {
  if (raw === null) return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(raw)) {
    throw new MockError(400, `${label}格式无效`);
  }
  const time = Date.parse(raw);
  const canonical = raw.includes(".") ? raw : raw.replace(/Z$/, ".000Z");
  if (!Number.isFinite(time) || new Date(time).toISOString() !== canonical) {
    throw new MockError(400, `${label}格式无效`);
  }
  if (label === "截止时间" && time <= Date.now()) {
    throw new MockError(400, "截止时间需要晚于当前时间");
  }
  return canonical;
}

export function parseSpecialPost(data: CreatePostInput): SpecialPostConfig | undefined {
  if (data.postType === "NORMAL" || data.postType === undefined) {
    if (data.typeConfig !== undefined) throw new MockError(400, "普通帖子不能携带类型配置");
    return;
  }
  const baseFields = ["topic", "closesAt", "allowChange"];
  if (!["POLL", "SCORE", "QA", "PREDICTION", "LOTTERY"].includes(data.postType)) throw new MockError(400, "暂不支持发布该类型帖子");
  const config = data.typeConfig;
  if (!config || typeof config.allowChange !== "boolean") throw new MockError(400, "改动规则无效");
  const base = { topic: requiredText(config.topic, 100, "主题"), closesAt: validateTime(config.closesAt, "截止时间"), allowChange: config.allowChange };
  if (data.postType === "POLL") {
    const { mode, resultsVisibility, options } = data.typeConfig;
    checkFields(data.typeConfig, [...baseFields, "mode", "resultsVisibility", "options"]);
    if (mode !== "SINGLE" && mode !== "MULTIPLE") throw new MockError(400, "请选择单选或多选");
    if (!["ALWAYS", "AFTER_PARTICIPATION", "AFTER_CLOSE"].includes(resultsVisibility)) {
      throw new MockError(400, "投票结果可见性无效");
    }
    return { postType: "POLL", typeConfig: { ...base, mode, resultsVisibility, options: entries(options, 2, "投票选项") } };
  }
  if (data.postType === "QA") {
    checkFields(data.typeConfig, [...baseFields, "answerMode"]);
    if (data.typeConfig.answerMode !== "SINGLE") throw new MockError(400, "问答模式无效");
    return { postType: "QA", typeConfig: { ...base, answerMode: "SINGLE" } };
  }
  if (data.postType === "PREDICTION") {
    const { options, resultsVisibility } = data.typeConfig;
    const keys = [...baseFields, "options", "resultsVisibility"];
    if ("opensAt" in data.typeConfig) keys.push("opensAt");
    checkFields(data.typeConfig, keys);
    if (!base.closesAt) throw new MockError(400, "请填写竞猜截止时间");
    const opensAt = validateTime(data.typeConfig.opensAt ?? null, "开始时间");
    if (opensAt && opensAt >= base.closesAt) throw new MockError(400, "开始时间须早于截止时间");
    if (!["ALWAYS", "AFTER_PARTICIPATION", "AFTER_CLOSE"].includes(resultsVisibility)) throw new MockError(400, "竞猜结果可见性无效");
    return { postType: "PREDICTION", typeConfig: { ...base, opensAt, resultsVisibility, options: entries(options, 2, "竞猜选项") } };
  }
  if (data.postType === "LOTTERY") {
    const { prize, winnerCount, eligibility, minParticipants } = data.typeConfig;
    const keys = [...baseFields, "prize", "winnerCount", "minParticipants"];
    if ("memberOnly" in data.typeConfig) keys.push("memberOnly");
    if ("eligibility" in data.typeConfig) keys.push("eligibility");
    checkFields(data.typeConfig, keys);
    if (!base.closesAt) throw new MockError(400, "请填写抽奖报名截止时间");
    if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) throw new MockError(400, "中奖人数需要是正整数");
    const minimum = minParticipants === undefined ? winnerCount : minParticipants;
    if (!Number.isInteger(minimum) || minimum < winnerCount) throw new MockError(400, "参与人数条件无效");
    const note = eligibility === undefined ? "" : inputText(eligibility, 240, "活动说明");
    return { postType: "LOTTERY", typeConfig: { ...base, prize: requiredText(prize, 200, "奖品"), winnerCount,
      ...(note ? { eligibility: note } : {}), minParticipants: minimum } };
  }
  const { instructions, targets } = data.typeConfig;
  const legacyFields = ["minScore", "maxScore"].filter((key) => Object.prototype.hasOwnProperty.call(data.typeConfig, key));
  checkFields(data.typeConfig, [...baseFields, ...legacyFields, "instructions", "targets"]);
  return { postType: "SCORE", typeConfig: { ...base, minScore: 2, maxScore: 10,
    instructions: inputText(instructions, 240, "评分说明"), targets: entries(targets, 1, "打分对象") } };
}

function target<T extends SpecialPostType>(context: MockContext, type: T) {
  const { state, params } = context;
  const post = publicPost(state, positiveInt(params[1]));
  const special = state.specialPosts?.[post.id];
  if (!special || special.postType !== type || post.postType !== type) throw new MockError(404, "帖子不支持此互动类型");
  return { post, config: special.typeConfig as Extract<SpecialPostConfig, { postType: T }>["typeConfig"] };
}

function timing(config: { closesAt: string | null }) {
  const now = Date.now();
  return { serverTime: new Date(now).toISOString(), closed: config.closesAt !== null && Date.parse(config.closesAt) <= now };
}

function eligible(state: MockState, post: Post, user: User | undefined, closed: boolean): InteractionPermission {
  if (closed) return { allowed: false, reason: "参与已截止" };
  const restricted = threadRestriction(state, post);
  if (restricted) return { allowed: false, reason: restricted };
  return user ? { allowed: true } : { allowed: false, signInRequired: true, reason: "登录后参与" };
}

function allowParticipation(state: MockState, post: Post, user: User, config: { closesAt: string | null }) {
  const { closed } = timing(config);
  const result = eligible(state, post, user, closed);
  if (!result.allowed) throw new MockError(closed ? 409 : 403, result.reason ?? "当前无法参与");
}

function pollState(state: MockState, post: Post, config: PollConfig, user?: User): PollState {
  const clock = timing(config);
  const records = state.pollVotes?.[post.id] ?? {};
  const myOptionIds = user ? records[user.id] ?? [] : [];
  const canSee = config.resultsVisibility === "ALWAYS" || clock.closed ||
    (config.resultsVisibility === "AFTER_PARTICIPATION" && myOptionIds.length > 0);
  const all = Object.values(records);
  const participation = eligible(state, post, user, clock.closed);
  return { ...clock, config, myOptionIds, comment: commentPermission(state, post, user),
    participation: participation.allowed && myOptionIds.length > 0 && !config.allowChange
      ? { allowed: false, reason: "此投票提交后不可修改" } : participation,
    summary: canSee ? { voters: all.length, options: config.options.map(({ id }) => ({
      optionId: id, votes: all.filter((ids) => ids.includes(id)).length,
    })) } : null };
}

export function scoreSummary(state: MockState, postId: number, config: ScoreConfig): ScoreState["summary"] {
  const all = Object.values(state.targetScores?.[postId] ?? {});
  return { participants: all.length, targets: config.targets.map(({ id }) => {
      const values = all.flatMap((scores) => scores.filter(({ targetId }) => targetId === id).map(({ score }) => score));
      const bins = new Map<number, number>();
      for (const score of values) bins.set(score, (bins.get(score) ?? 0) + 1);
      return { targetId: id, count: values.length,
        average: values.length ? Math.round(values.reduce((sum, score) => sum + score, 0) / values.length * 100) / 100 : null,
        distribution: [...bins].sort(([a], [b]) => a - b).map(([score, count]) => ({ score, count })) };
  }) };
}

function scoreState(state: MockState, post: Post, config: ScoreConfig, user?: User): ScoreState {
  const clock = timing(config);
  const myScores = user ? state.targetScores?.[post.id]?.[user.id] ?? [] : [];
  const participation = eligible(state, post, user, clock.closed);
  const comments = new Map<number, number>();
  for (const item of state.comments ?? []) {
    if (item.postId === post.id && item.authorId === user?.id && item.score && (item.status === "PUBLISHED" || item.status === "PENDING")) {
      comments.set(item.score.targetId, item.score.score);
    }
  }
  return { ...clock, config, myScores, commentedScores: [...comments].map(([targetId, score]) => ({ targetId, score })),
    comment: commentPermission(state, post, user), summary: scoreSummary(state, post.id, config),
    participation: participation.allowed && !config.allowChange && myScores.length === config.targets.length
      ? { allowed: false, reason: "所有对象均已评分且不可修改" } : participation };
}

function optionalComment(context: MockContext, post: Post, user: User, alsoComment: unknown, text: string) {
  if (typeof alsoComment !== "boolean") throw new MockError(400, "附带评论选项无效");
  if (!alsoComment) return null;
  const data: CreateCommentInput = { parentId: null, body: text, attachments: [] };
  return createDiscussionComment(context, post, user, data, true);
}

function pollSubmission(context: MockContext): SpecialParticipationResult<PollState> {
  const { state } = context;
  const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "POLL");
  allowParticipation(state, post, user, config);
  const { optionIds, alsoComment } = fields<SubmitPollInput>(context, "optionIds", "alsoComment");
  if (!Array.isArray(optionIds) || !optionIds.length || new Set(optionIds).size !== optionIds.length ||
      !optionIds.every((id) => config.options.some((option) => option.id === id)) ||
      (config.mode === "SINGLE" && optionIds.length !== 1) || typeof alsoComment !== "boolean") {
    throw new MockError(400, "投票选项不符合规则");
  }
  const current = state.pollVotes?.[post.id]?.[user.id];
  const selected = config.options.filter(({ id }) => optionIds.includes(id));
  if (current && current.length === selected.length && selected.every(({ id }) => current.includes(id))) {
    return { state: pollState(state, post, config, user), comment: null };
  }
  if (current && !config.allowChange) throw new MockError(409, "此投票提交后不可修改");
  const comment = optionalComment(context, post, user, alsoComment, `投票：${selected.map(({ label }) => label).join("、")}`);
  ((state.pollVotes ??= {})[post.id] ??= {})[user.id] = selected.map(({ id }) => id);
  return { state: pollState(state, post, config, user), comment };
}

function validScores(scores: ScoreValue[], config: ScoreConfig) {
  return Array.isArray(scores) && scores.length > 0 && scores.length <= config.targets.length &&
    scores.every((row) => row && Object.keys(row).length === 2 && Number.isInteger(row.score) &&
      row.score >= 2 && row.score <= 10 && row.score % 2 === 0 && config.targets.some(({ id }) => id === row.targetId)) &&
    new Set(scores.map(({ targetId }) => targetId)).size === scores.length;
}

function scoreSubmission(context: MockContext): SpecialParticipationResult<ScoreState> {
  const { state } = context;
  const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "SCORE");
  allowParticipation(state, post, user, config);
  const { scores, alsoComment } = fields<SubmitScoreInput>(context, "scores", "alsoComment");
  if (!validScores(scores, config) || typeof alsoComment !== "boolean") throw new MockError(400, "打分对象或分值不符合规则");
  const current = new Map((state.targetScores?.[post.id]?.[user.id] ?? []).map(({ targetId, score }) => [targetId, score]));
  const changed = scores.filter(({ targetId, score }) => current.get(targetId) !== score);
  if (!changed.length) return { state: scoreState(state, post, config, user), comment: null };
  if (!config.allowChange && changed.some(({ targetId }) => current.has(targetId))) throw new MockError(409, "已提交的对象不可改分");
  const text = changed.map(({ targetId, score }) => `${config.targets.find(({ id }) => id === targetId)!.label} ${score} 分`);
  const comment = optionalComment(context, post, user, alsoComment, `打分：${text.join("、")}`);
  for (const { targetId, score } of changed) current.set(targetId, score);
  ((state.targetScores ??= {})[post.id] ??= {})[user.id] = [...current].map(([targetId, score]) => ({ targetId, score }));
  return { state: scoreState(state, post, config, user), comment };
}

function qaState(state: MockState, post: Post, config: { topic: string; closesAt: string | null; allowChange: boolean; answerMode: "SINGLE" }, user?: User): QaState {
  const answers = (state.qaAnswers?.[post.id] ?? []).filter((answer) => answer.status === "PUBLISHED");
  const acceptedAnswerId = answers.find((answer) => answer.id === state.qaAccepted?.[post.id])?.id ?? null;
  return { ...timing(config), config, answers, acceptedAnswerId,
    participation: eligible(state, post, user, timing(config).closed),
    comment: commentPermission(state, post, user),
    accept: user?.id === post.author.id ? { allowed: true } : { allowed: false, reason: "只有提问者可以采纳答案" } };
}

function answerSubmission(context: MockContext): SpecialParticipationResult<QaState> {
  const { state } = context;
  const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "QA");
  allowParticipation(state, post, user, config);
  const { body } = fields<SubmitQaAnswerInput>(context, "body");
  const text = inputText(body, 2000, "回答");
  if (!text) throw new MockError(400, "回答不能为空");
  const answer: QaAnswer = { id: state.nextId++, body: text, author: { id: user.id, displayName: user.displayName },
    status: "PUBLISHED", accepted: false, createdAt: new Date().toISOString() };
  ((state.qaAnswers ??= {})[post.id] ??= []).push(answer);
  return { state: qaState(state, post, config, user), comment: null };
}

function acceptAnswer(context: MockContext): SpecialParticipationResult<QaState> {
  const { state } = context;
  const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "QA");
  if (post.author.id !== user.id) throw new MockError(403, "只有提问者可以采纳答案");
  const { answerId } = fields<AcceptQaAnswerInput>(context, "answerId");
  const answers = (state.qaAnswers?.[post.id] ?? []).filter((answer) => answer.status === "PUBLISHED");
  const answer = answers.find(({ id }) => id === answerId);
  if (!answer) throw new MockError(404, "答案不存在或已失效");
  if (state.qaAccepted?.[post.id] === answer.id && !config.allowChange) return { state: qaState(state, post, config, user), comment: null };
  if (answers.some((row) => row.id === state.qaAccepted?.[post.id]) && !config.allowChange) throw new MockError(409, "该问答已经有采纳答案");
  (state.qaAccepted ??= {})[post.id] = answer.id;
  for (const row of state.qaAnswers![post.id]) row.accepted = row.id === answer.id;
  return { state: qaState(state, post, config, user), comment: null };
}

function predictionState(state: MockState, post: Post, config: PredictionConfig, user?: User): PredictionState {
  const clock = timing(config);
  const records = state.predictionVotes?.[post.id] ?? {};
  const myOptionId = user ? records[user.id] ?? null : null;
  const resultOptionId = state.predictionResults?.[post.id] ?? null;
  const canSee = config.resultsVisibility === "ALWAYS" || clock.closed || (config.resultsVisibility === "AFTER_PARTICIPATION" && myOptionId !== null);
  const beforeOpen = config.opensAt && Date.parse(config.opensAt) > Date.now();
  return { ...clock, config, myOptionId, resultOptionId, resultPublishedAt: state.predictionPublishedAt?.[post.id] ?? null,
    participation: beforeOpen ? { allowed: false, reason: "竞猜尚未开始" } :
      myOptionId !== null && !config.allowChange ? { allowed: false, reason: "预测已提交" } : eligible(state, post, user, clock.closed),
    comment: commentPermission(state, post, user),
    publishResult: user?.id === post.author.id ? { allowed: true } : { allowed: false, reason: "只有发布者可以公布竞猜结果" },
    summary: canSee ? config.options.map(({ id }) => ({ optionId: id, predictions: Object.values(records).filter((value) => value === id).length })) : null };
}

function fixtureNow() { return new Date().toISOString(); }

function predictionSubmission(context: MockContext): SpecialParticipationResult<PredictionState> {
  const { state } = context; const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "PREDICTION"); allowParticipation(state, post, user, config);
  if (config.opensAt && Date.parse(config.opensAt) > Date.now()) throw new MockError(409, "竞猜尚未开始");
  const { optionId } = fields<SubmitPredictionInput>(context, "optionId");
  if (!config.options.some(({ id }) => id === optionId)) throw new MockError(400, "竞猜选项无效");
  const current = state.predictionVotes?.[post.id]?.[user.id];
  if (current === optionId) return { state: predictionState(state, post, config, user), comment: null };
  if (current !== undefined && !config.allowChange) throw new MockError(409, "预测提交后不可修改");
  ((state.predictionVotes ??= {})[post.id] ??= {})[user.id] = optionId;
  return { state: predictionState(state, post, config, user), comment: null };
}

function publishPredictionResult(context: MockContext): SpecialParticipationResult<PredictionState> {
  const { state } = context; const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "PREDICTION");
  if (post.author.id !== user.id) throw new MockError(403, "只有发布者可以公布竞猜结果");
  if (!timing(config).closed) throw new MockError(409, "竞猜尚未截止");
  const { optionId } = fields<PublishPredictionResultInput>(context, "optionId");
  if (!config.options.some(({ id }) => id === optionId)) throw new MockError(400, "竞猜结果无效");
  const current = state.predictionResults?.[post.id];
  if (current !== undefined && current !== null && current !== optionId) throw new MockError(409, "竞猜结果已经公布");
  ((state.predictionResults ??= {})[post.id]) = optionId;
  (state.predictionPublishedAt ??= {})[post.id] ??= fixtureNow();
  return { state: predictionState(state, post, config, user), comment: null };
}

function lotteryState(state: MockState, post: Post, config: LotteryConfig, user?: User): LotteryState {
  const clock = timing(config); const participants = state.lotteryParticipants?.[post.id] ?? [];
  const outcome = state.lotteryOutcomes?.[post.id] ?? { outcome: "PENDING" as const, winners: [], resultAt: null };
  return { ...clock, config, participantCount: participants.length, participated: user ? participants.includes(user.id) : false,
    outcome: outcome.outcome, winners: outcome.winners, resultAt: outcome.resultAt,
    myResult: user && participants.includes(user.id) && outcome.outcome === "DRAWN"
      ? (outcome.winners.includes(user.id) ? "WINNER" : "NOT_WINNER") : null,
    participation: eligible(state, post, user, clock.closed || outcome.outcome !== "PENDING"), comment: commentPermission(state, post, user),
    draw: user?.id === post.author.id ? { allowed: true } : { allowed: false, reason: "只有发布者可以开奖" } };
}

function lotterySubmission(context: MockContext): SpecialParticipationResult<LotteryState> {
  const { state } = context; const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "LOTTERY"); allowParticipation(state, post, user, config);
  const outcome = state.lotteryOutcomes?.[post.id]?.outcome;
  if (outcome && outcome !== "PENDING") throw new MockError(409, "活动已结束或取消");
  const data = fields<SubmitLotteryInput>(context);
  if (Object.keys(data).length) throw new MockError(400, "报名请求格式无效");
  const participants = ((state.lotteryParticipants ??= {})[post.id] ??= []);
  if (!participants.includes(user.id)) {
    if (participants.length >= 10000) throw new MockError(409, "报名人数已达上限");
    participants.push(user.id);
  }
  return { state: lotteryState(state, post, config, user), comment: null };
}

function lotteryDraw(context: MockContext): LotteryState {
  const { state } = context; const { user } = sessionAccount(context).account;
  const { post, config } = target(context, "LOTTERY");
  if (post.author.id !== user.id) throw new MockError(403, "只有发布者可以开奖");
  if (!timing(config).closed) throw new MockError(409, "抽奖尚未截止");
  const participants = state.lotteryParticipants?.[post.id] ?? [];
  const current = state.lotteryOutcomes?.[post.id];
  if (current && current.outcome !== "PENDING") return lotteryState(state, post, config, user);
  const outcome = participants.length < (config.minParticipants ?? config.winnerCount) ? "INSUFFICIENT" : "DRAWN";
  const winners = outcome === "DRAWN" ? participants.slice(0, config.winnerCount) : [];
  const result = ((state.lotteryOutcomes ??= {})[post.id] = { outcome, winners, resultAt: fixtureNow() });
  for (const participantId of participants) notify(state, participantId, { kind: "LOTTERY_RESULT", title: outcome === "DRAWN" && winners.includes(participantId) ? "抽奖中奖了" : "抽奖结果已公布", message: outcome === "DRAWN" && winners.includes(participantId) ? `你中了「${config.prize}」。` : outcome === "INSUFFICIENT" ? "参与人数不足，活动未开奖。" : `「${config.prize}」已完成开奖。`, target: { type: "POST", postId: post.id } });
  return lotteryState(state, post, config, user);
}

export const specialPostRoutes: MockRoute[] = [
  ["GET", /^\/posts\/(\d+)\/poll$/, (context) => {
    const { post, config } = target(context, "POLL");
    return pollState(context.state, post, config, viewer(context));
  }],
  ["POST", /^\/posts\/(\d+)\/poll$/, pollSubmission],
  ["GET", /^\/posts\/(\d+)\/score$/, (context) => {
    const { post, config } = target(context, "SCORE");
    return scoreState(context.state, post, config, viewer(context));
  }],
  ["POST", /^\/posts\/(\d+)\/score$/, scoreSubmission],
  ["GET", /^\/posts\/(\d+)\/qa$/, (context) => { const { post, config } = target(context, "QA"); return qaState(context.state, post, config, viewer(context)); }],
  ["POST", /^\/posts\/(\d+)\/qa\/answers$/, answerSubmission],
  ["POST", /^\/posts\/(\d+)\/qa\/accept$/, acceptAnswer],
  ["GET", /^\/posts\/(\d+)\/prediction$/, (context) => { const { post, config } = target(context, "PREDICTION"); return predictionState(context.state, post, config, viewer(context)); }],
  ["POST", /^\/posts\/(\d+)\/prediction$/, predictionSubmission],
  ["POST", /^\/posts\/(\d+)\/prediction\/result$/, publishPredictionResult],
  ["GET", /^\/posts\/(\d+)\/lottery$/, (context) => { const { post, config } = target(context, "LOTTERY"); return lotteryState(context.state, post, config, viewer(context)); }],
  ["POST", /^\/posts\/(\d+)\/lottery$/, lotterySubmission],
  ["POST", /^\/posts\/(\d+)\/lottery\/draw$/, lotteryDraw],
];
