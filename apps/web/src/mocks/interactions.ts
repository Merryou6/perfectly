import { notifyReply } from "./notification-events";
import { dispatchHook } from "./event-hooks";
import type {
  Comment, CommentPrediction, CommentWriteResult, CreateCommentInput, InteractionPermission, Post, PostInteractionState,
  OwnCommentStatus, PostInteractionSummary, PostRatingState, RatingSummary, SubmitPostRatingInput, UpdateCommentInput, User,
} from "@perfectly/contracts";
import { isPublicComment, isReadableComment, rootAllowsReplies } from "./comment-visibility";
import { describeAttachments, readAttachmentInput } from "./files";
import { authorNotice, evaluateSubmission, recordSubmission } from "./moderation-engine";
import { viewerKey, type MockComment, type MockState } from "./fixtures";
import {
  archivedPostSection, body, canManage, inputText, isPublicPost, membershipOf, MockError, paginate, positiveInt, publicPost,
  sessionAccount, type MockContext, type MockRoute,
} from "./router";

const maxBodyLength = 2000;
const defaultRatingRules = { minScore: 1, maxScore: 5, allowUpdate: true };

function ratingRules(state: MockState, post: Post) {
  const rules = state.interactionRules?.[post.id]?.rating;
  return post.postType === "NORMAL" ? (rules === undefined ? defaultRatingRules : rules) : null;
}

function ratingSummary(state: MockState, postId: number): RatingSummary {
  const scores = Object.values(state.ratings?.[postId] ?? {});
  return {
    count: scores.length,
    average: scores.length ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length * 100) / 100 : null,
  };
}

function countComments(state: MockState, postId: number) {
  return state.comments?.filter((comment) => comment.postId === postId && isPublicComment(state, comment)).length ?? 0;
}

export function interactionSummary(state: MockState, post: Post): PostInteractionSummary {
  return {
    commentCount: countComments(state, post.id),
    ...(ratingRules(state, post) ? { rating: ratingSummary(state, post.id) } : {}),
  };
}

export function viewer(context: MockContext) {
  return context.request.headers.Authorization ? sessionAccount(context).account.user : undefined;
}

export function threadRestriction(state: MockState, post: Post) {
  if (post.locked) return "帖子已锁定";
  if (archivedPostSection(state, post)) return "帖子所在分区已归档";
  return "";
}

export function commentPermission(state: MockState, post: Post, user?: User): InteractionPermission {
  const rules = state.interactionRules?.[post.id];
  const locked = threadRestriction(state, post);
  if (locked) return { allowed: false, reason: locked };
  if (rules?.commentsClosed) return { allowed: false, reason: "这篇帖子已关闭评论" };
  if (!user) return { allowed: false, reason: "登录后参与评论", signInRequired: true };
  if (state.mutedCommenters?.[viewerKey(post.community.id, user.id)]) return { allowed: false, reason: "你在此社区已被禁言" };
  if (rules?.memberCommentsOnly && !canManage(state, post.community.id, user) &&
      membershipOf(state, post.community.id, user.id)?.status !== "APPROVED") {
    return { allowed: false, reason: "加入社区后才能评论" };
  }
  return { allowed: true };
}

function permission(reason: string): InteractionPermission {
  return reason ? { allowed: false, reason } : { allowed: true };
}

function readRating(state: MockState, post: Post, user: User | undefined): PostRatingState | null {
  const rules = ratingRules(state, post);
  if (!rules) return null;
  const myScore = user ? state.ratings?.[post.id]?.[user.id] ?? null : null;
  const restriction = threadRestriction(state, post) || (myScore !== null && !rules.allowUpdate ? "此帖的评分提交后不可修改" : "");
  const submit = !restriction && !user ? { allowed: false, reason: "登录后可以评分", signInRequired: true } : permission(restriction);
  return { ...rules, ...ratingSummary(state, post.id), myScore, submit };
}

function repliesOf(state: MockState, root: MockComment, viewerId?: number) {
  return rootAllowsReplies(root) ? (state.comments ?? []).filter((comment) =>
    comment.postId === root.postId && comment.parentId === root.id && isReadableComment(comment, viewerId),
  ) : [];
}

function describeComment(state: MockState, post: Post, comment: MockComment, user?: User): Comment {
  const { id, postId, parentId, status, createdAt, updatedAt } = comment;
  const author = state.accounts.find((account) => account.user.id === comment.authorId)?.user;
  const deleted = status === "DELETED";
  const isOwner = user?.id === comment.authorId;
  const moderation = isOwner ? authorNotice(state, "COMMENT", id) : undefined;
  const canParticipate = commentPermission(state, post, user).allowed;
  return {
    id, postId, parentId, status, createdAt, updatedAt,
    author: !deleted && author ? {
      id: author.id, username: author.username, displayName: author.displayName, avatarUrl: author.avatarUrl,
      ...(author.avatarFileId !== undefined ? { avatarFileId: author.avatarFileId } : {}),
    } : null,
    body: deleted ? null : comment.body,
    ...(!deleted && comment.score ? { score: comment.score } : {}),
    ...(!deleted && comment.prediction ? { prediction: comment.prediction } : {}),
    attachments: deleted ? [] : describeAttachments(state, comment.attachments, post.community.id) ?? [],
    replyCount: repliesOf(state, comment, user?.id).length,
    actions: {
      reply: parentId === null && status === "PUBLISHED" && canParticipate,
      edit: !deleted && isOwner && canParticipate,
      remove: !deleted && Boolean(user && (canManage(state, post.community.id, user) || (isOwner && canParticipate))),
    },
    ...(moderation ? { moderation } : {}),
  };
}

function findComment(state: MockState, id: number) {
  const comment = state.comments?.find((item) => item.id === id);
  if (!comment) throw new MockError(404, "评论不存在或已删除");
  return comment;
}

function readableTarget(state: MockState, comment: MockComment, user: User) {
  if (!isReadableComment(comment, user.id)) throw new MockError(404, "评论不存在或已删除");
  if (comment.parentId !== null) {
    const root = findComment(state, comment.parentId);
    if (root.postId !== comment.postId || !rootAllowsReplies(root)) throw new MockError(404, "评论不可见");
  }
}

function readInput<T extends object>(context: MockContext, fields: Array<keyof T>, optional: Array<keyof T> = []) {
  const data = body<T>(context.request);
  if (typeof data !== "object" || Array.isArray(data) ||
      !Object.keys(data).every((field) => fields.includes(field as keyof T) || optional.includes(field as keyof T)) ||
      !fields.every((field) => Object.prototype.hasOwnProperty.call(data, field))) {
    throw new MockError(400, "提交字段无效");
  }
  return data;
}

function commentContent(state: MockState, post: Post, user: User, data: UpdateCommentInput) {
  const text = data.body === null ? null : inputText(data.body, maxBodyLength, "评论正文").replace(/\r\n?/g, "\n") || null;
  const attachments = readAttachmentInput(state, data.attachments, user.id, { communityId: post.community.id, purpose: "COMMENT" });
  if (!text && !attachments.length) throw new MockError(400, "请填写正文或添加至少一个已就绪的附件");
  return { body: text, attachments };
}

function requireCommentPermission(state: MockState, post: Post, user: User) {
  const permission = commentPermission(state, post, user);
  if (!permission.allowed) throw new MockError(403, permission.reason ?? "没有评论权限");
}

export function createDiscussionComment(
  context: MockContext, post: Post, user: User, data: CreateCommentInput, rejectOnModeration = false,
): CommentWriteResult {
  const { state } = context;
  requireCommentPermission(state, post, user);
  if (data.score !== undefined) {
    const { score } = data;
    const current = state.targetScores?.[post.id]?.[user.id]?.find(({ targetId }) => targetId === score?.targetId);
    if (post.postType !== "SCORE" || data.parentId !== null) throw new MockError(400, "只有打分帖的一级评论可以附带评分");
    if (!score || typeof score !== "object" || Array.isArray(score) || Object.keys(score).length !== 2 ||
        !Number.isInteger(score.targetId) || !Number.isInteger(score.score)) throw new MockError(400, "评分格式无效");
    if (!current || current.score !== score.score) throw new MockError(409, "评分已变化，请刷新后再发布评论");
    const prior = [...(state.comments ?? [])].reverse().find((item) => item.postId === post.id && item.authorId === user.id &&
      item.score?.targetId === score.targetId && (item.status === "PUBLISHED" || item.status === "PENDING"));
    if (prior?.score?.score === score.score) return { comment: describeComment(state, post, prior, user), commentCount: countComments(state, post.id) };
  }
  if (data.parentId !== null) {
    if (typeof data.parentId !== "number") throw new MockError(400, "父评论 ID 无效");
    const root = findComment(state, positiveInt(data.parentId));
    if (root.postId !== post.id) throw new MockError(404, "回复目标不在当前帖子");
    if (root.parentId !== null || root.status !== "PUBLISHED") throw new MockError(409, "回复目标已不可用");
  }
  let prediction: CommentPrediction | undefined;
  if (data.predictionOptionId !== undefined) {
    const optionId = data.predictionOptionId;
    const special = state.specialPosts?.[post.id];
    if (post.postType !== "PREDICTION" || special?.postType !== "PREDICTION" || data.parentId !== null) {
      throw new MockError(400, "只有竞猜帖的一级评论可以附带竞猜选项");
    }
    if (!Number.isInteger(optionId) || optionId < 1) throw new MockError(400, "竞猜选项格式无效");
    if (state.predictionVotes?.[post.id]?.[user.id] !== optionId) throw new MockError(409, "请先提交该选项的预测，或刷新后再发布评论");
    const option = special.typeConfig.options.find(({ id }) => id === optionId);
    if (!option) throw new MockError(409, "竞猜选项已变化，请刷新后再发布评论");
    prediction = { optionId, label: option.label };
  }
  const content = commentContent(state, post, user, data);
  const evaluation = evaluateSubmission(state, post.community.id, content.body ?? "",
    Boolean(state.interactionRules?.[post.id]?.reviewComments), context.moderationScenario);
  if (rejectOnModeration && evaluation.result === "REJECTED") throw new MockError(422, "附带评论未通过审核");
  const now = new Date().toISOString();
  const comment: MockComment = { ...content, id: state.nextId++, postId: post.id, authorId: user.id,
    ...(data.score ? { score: data.score } : {}),
    ...(prediction ? { prediction } : {}),
    parentId: data.parentId, status: evaluation.result, createdAt: now, updatedAt: now };
  (state.comments ??= []).push(comment);
  recordSubmission(state, "COMMENT", comment.id, evaluation);
  notifyReply(state, comment);
  if (comment.status === "PUBLISHED") dispatchHook(state, post.community, "comment.published", { user, post, comment });
  return { comment: describeComment(state, post, comment, user), commentCount: countComments(state, post.id) };
}

export const interactionRoutes: MockRoute[] = [
  ["GET", /^\/comments\/mine$/, (context) => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const rows: OwnCommentStatus[] = (state.comments ?? []).filter(({ authorId }) => user.id === authorId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id).map((comment) => {
        const post = state.posts.find(({ id }) => id === comment.postId);
        const available = Boolean(post && isPublicPost(state, post));
        const moderatorNotice = authorNotice(state, "COMMENT", comment.id);
        const notice = moderatorNotice?.result === comment.status ? moderatorNotice : { result: comment.status,
          reason: { PUBLISHED: "评论已发布", PENDING: "评论待审核", HIDDEN: "评论已隐藏", DELETED: "评论已删除", REJECTED: "评论未通过审核" }[comment.status] };
        return { id: comment.id, postId: comment.postId, postTitle: available ? post?.title ?? null : null,
          body: comment.status === "DELETED" ? null : comment.body, publicPost: available, createdAt: comment.createdAt, moderation: notice };
      });
    return paginate(rows, query);
  }],
  ["GET", /^\/posts\/(\d+)\/interaction$/, (context): PostInteractionState => {
    const { state, params } = context;
    const post = publicPost(state, positiveInt(params[1]));
    const user = viewer(context);
    return {
      commentCount: countComments(state, post.id),
      comments: { maxBodyLength, create: commentPermission(state, post, user) },
      rating: readRating(state, post, user),
    };
  }],
  ["GET", /^\/posts\/(\d+)\/comments$/, (context) => {
    const { state, params, query } = context;
    const post = publicPost(state, positiveInt(params[1]));
    const user = viewer(context);
    let items: MockComment[];
    if (query.has("parentId")) {
      const root = findComment(state, positiveInt(query.get("parentId")));
      if (root.postId !== post.id || !rootAllowsReplies(root)) throw new MockError(404, "回复所属评论不可访问");
      items = repliesOf(state, root, user?.id);
      if (root.status === "DELETED" && !items.length) throw new MockError(404, "回复所属评论不可访问");
    } else {
      items = (state.comments ?? []).filter((comment) => comment.postId === post.id && comment.parentId === null &&
        (isReadableComment(comment, user?.id) || (comment.status === "DELETED" && repliesOf(state, comment, user?.id).length)));
    }
    const result = paginate(items.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id), query);
    return { ...result, items: result.items.map((comment) => describeComment(state, post, comment, user)) };
  }],
  ["POST", /^\/posts\/(\d+)\/comments$/, (context): CommentWriteResult => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const post = publicPost(state, positiveInt(params[1]));
    const data = readInput<CreateCommentInput>(context, ["parentId", "body", "attachments"], ["score", "predictionOptionId"]);
    return createDiscussionComment(context, post, user, data);
  }],
  ["PATCH", /^\/comments\/(\d+)$/, (context): CommentWriteResult => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const comment = findComment(state, positiveInt(params[1]));
    const post = publicPost(state, comment.postId);
    readableTarget(state, comment, user);
    if (comment.authorId !== user.id) throw new MockError(403, "只能编辑自己的评论");
    requireCommentPermission(state, post, user);
    const data = readInput<UpdateCommentInput>(context, ["body", "attachments"]);
    const content = commentContent(state, post, user, data);
    const evaluation = evaluateSubmission(state, post.community.id, content.body ?? "",
      Boolean(state.interactionRules?.[post.id]?.reviewComments), context.moderationScenario);
    Object.assign(comment, content, { updatedAt: new Date().toISOString(), status: evaluation.result });
    recordSubmission(state, "COMMENT", comment.id, evaluation);
    notifyReply(state, comment);
    return { comment: describeComment(state, post, comment, user), commentCount: countComments(state, post.id) };
  }],
  ["DELETE", /^\/comments\/(\d+)$/, (context): CommentWriteResult => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const comment = findComment(state, positiveInt(params[1]));
    const post = publicPost(state, comment.postId);
    readableTarget(state, comment, user);
    if (!canManage(state, post.community.id, user)) {
      if (comment.authorId !== user.id) throw new MockError(403, "没有权限删除此评论");
      requireCommentPermission(state, post, user);
    }
    comment.status = "DELETED";
    comment.updatedAt = new Date().toISOString();
    return { comment: null, commentCount: countComments(state, post.id) };
  }],
  ["POST", /^\/posts\/(\d+)\/rating$/, (context): PostRatingState => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const post = publicPost(state, positiveInt(params[1]));
    const rules = ratingRules(state, post);
    if (!rules) throw new MockError(403, "这篇帖子未开启普通评分");
    const restriction = threadRestriction(state, post);
    if (restriction) throw new MockError(403, restriction);
    const { score } = readInput<SubmitPostRatingInput>(context, ["score"]);
    if (!Number.isInteger(score) || score < rules.minScore || score > rules.maxScore) {
      throw new MockError(400, `评分需要是 ${rules.minScore}–${rules.maxScore} 的整数`);
    }
    const scores = (state.ratings ??= {})[post.id] ??= {};
    if (scores[user.id] !== undefined && scores[user.id] !== score && !rules.allowUpdate) {
      throw new MockError(409, "此帖的评分提交后不可修改");
    }
    scores[user.id] = score;
    return readRating(state, post, user)!;
  }],
];
