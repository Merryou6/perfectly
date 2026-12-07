import type {
  CreateCommentInput, CreatePostInput, InteractionPermission, PollConfig, PollState, Post, ScoreConfig, ScoreState,
  ScoreValue, SpecialParticipationResult, SpecialPostConfig, SpecialPostType, SubmitPollInput, SubmitScoreInput, User,
} from "@perfectly/contracts";
import { fields, requiredText } from "./admin-support";
import type { MockState } from "./fixtures";
import { commentPermission, createDiscussionComment, threadRestriction, viewer } from "./interactions";
import { inputText, MockError, positiveInt, publicPost, sessionAccount, type MockContext, type MockRoute } from "./router";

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

function validateDeadline(raw: unknown) {
  if (raw === null) return null;
  if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(raw)) {
    throw new MockError(400, "截止时间格式无效");
  }
  const time = Date.parse(raw);
  const canonical = raw.includes(".") ? raw : raw.replace(/Z$/, ".000Z");
  if (!Number.isFinite(time) || new Date(time).toISOString() !== canonical || time <= Date.now()) {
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
  if (data.postType !== "POLL" && data.postType !== "SCORE") throw new MockError(400, "暂不支持发布该类型帖子");
  const config = data.typeConfig;
  if (!config || typeof config.allowChange !== "boolean") throw new MockError(400, "改动规则无效");
  const base = { topic: requiredText(config.topic, 100, "主题"), closesAt: validateDeadline(config.closesAt), allowChange: config.allowChange };
  if (data.postType === "POLL") {
    const { mode, resultsVisibility, options } = data.typeConfig;
    checkFields(data.typeConfig, [...baseFields, "mode", "resultsVisibility", "options"]);
    if (mode !== "SINGLE" && mode !== "MULTIPLE") throw new MockError(400, "请选择单选或多选");
    if (!["ALWAYS", "AFTER_PARTICIPATION", "AFTER_CLOSE"].includes(resultsVisibility)) {
      throw new MockError(400, "投票结果可见性无效");
    }
    return { postType: "POLL", typeConfig: { ...base, mode, resultsVisibility, options: entries(options, 2, "投票选项") } };
  }
  const { minScore, maxScore, instructions, targets } = data.typeConfig;
  checkFields(data.typeConfig, [...baseFields, "minScore", "maxScore", "instructions", "targets"]);
  if (!Number.isInteger(minScore) || !Number.isInteger(maxScore) || minScore < 0 || maxScore > 100 || minScore >= maxScore) {
    throw new MockError(400, "评分下限与上限需要为 0 至 100 内不同整数");
  }
  return { postType: "SCORE", typeConfig: { ...base, minScore, maxScore,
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

function scoreState(state: MockState, post: Post, config: ScoreConfig, user?: User): ScoreState {
  const clock = timing(config);
  const records = state.targetScores?.[post.id] ?? {};
  const myScores = user ? records[user.id] ?? [] : [];
  const all = Object.values(records);
  const participation = eligible(state, post, user, clock.closed);
  return { ...clock, config, myScores, comment: commentPermission(state, post, user),
    participation: participation.allowed && !config.allowChange && myScores.length === config.targets.length
      ? { allowed: false, reason: "所有对象均已评分且不可修改" } : participation,
    summary: { participants: all.length, targets: config.targets.map(({ id }) => {
      const values = all.flatMap((scores) => scores.filter(({ targetId }) => targetId === id).map(({ score }) => score));
      const bins = new Map<number, number>();
      for (const score of values) bins.set(score, (bins.get(score) ?? 0) + 1);
      return { targetId: id, count: values.length,
        average: values.length ? Math.round(values.reduce((sum, score) => sum + score, 0) / values.length * 100) / 100 : null,
        distribution: [...bins].sort(([a], [b]) => a - b).map(([score, count]) => ({ score, count })) };
    }) } };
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
      row.score >= config.minScore && row.score <= config.maxScore && config.targets.some(({ id }) => id === row.targetId)) &&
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
];
