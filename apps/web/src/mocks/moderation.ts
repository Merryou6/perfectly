import { notify, notifyReply } from "./notification-events";
import { dispatchHook } from "./event-hooks";
import type {
  CommunityModerationPolicy, ModerationContentStatus, ModerationItem, ModerationItemDetail,
  ModerationPreviewInput, ModerationTargetType, ModerationVerdict, ReviewContentInput, SensitiveWord, SensitiveWordInput,
} from "@perfectly/contracts";
import { moderationModes, moderationRuleLength, moderationRuleLimit } from "@perfectly/contracts/moderation-policy";
import { bool, fields, requireCommunityAdmin, requirePlatformAdmin, requiredText, userSummary } from "./admin-support";
import { describeAttachments, moderationFile } from "./files";
import { driveCapacityReason, mockDriveHasRoom, rejectPendingDriveFiles, reserveMockDriveFile } from "./drive";
import { recordEvent } from "./channels";
import type { MockState } from "./fixtures";
import { addAudit, historyKey, historyOf, policyOf, previewSubmission, wordKey, wordsOf } from "./moderation-engine";
import { specialConfigText } from "./special-posts";
import { body, canManage, dateFilter, inputText, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

const itemStatuses = ["PUBLISHED", "PENDING", "HIDDEN", "REJECTED", "DELETED"];
const policyActions = ["PASS", "REVIEW", "REJECT"];

function scopedUser(context: MockContext, communityId: number | null) {
  if (communityId === null) return requirePlatformAdmin(context);
  return requireCommunityAdmin(context, communityId).user;
}

function currentTarget(state: MockState, type: ModerationTargetType, id: number) {
  const comment = type === "COMMENT" ? state.comments?.find((item) => item.id === id) : undefined;
  const post = state.posts.find((post) => post.id === (comment?.postId ?? id));
  if (!post || (type === "COMMENT" && !comment)) throw new MockError(404, "内容不存在");
  return { post, comment, target: comment ?? post };
}

function contentItem(state: MockState, type: ModerationTargetType, id: number): ModerationItem {
  if (type === "FILE") {
    const file = state.files?.[id];
    const owner = file && state.accounts.find(({ user }) => user.id === file.ownerId)?.user;
    if (!file?.communityId || file.purpose !== "DRIVE" || !owner) throw new MockError(404, "文件不存在");
    const createdAt = new Date(file.uploadedAt).toISOString();
    return { type, id, postId: 0, communityId: file.communityId, sectionId: null, author: userSummary(owner),
      title: file.summary.name, body: file.summary.mimeType, status: file.summary.reviewStatus ?? "PUBLISHED", createdAt,
      revision: `${createdAt}:${historyOf(state, type, id)?.audit.at(-1)?.id ?? 0}` };
  }
  const { post, comment, target } = currentTarget(state, type, id);
  const authorId = comment?.authorId ?? post.author.id;
  const author = state.accounts.find(({ user }) => user.id === authorId)?.user;
  const history = historyOf(state, type, id);
  const configText = type === "POST" ? specialConfigText(state.specialPosts?.[post.id]) : [];
  return {
    type, id, postId: post.id, communityId: post.community.id, sectionId: post.section.id,
    author: author ? userSummary(author) : post.author,
    title: type === "POST" ? post.title : null,
    body: configText.length ? [target.body, ...configText].filter(Boolean).join("\n") : target.body, status: target.status,
    createdAt: target.createdAt, revision: `${target.updatedAt}:${history?.audit.at(-1)?.id ?? 0}`,
  };
}

function scopedTarget(context: MockContext, type: ModerationTargetType, id: number) {
  const item = contentItem(context.state, type, id);
  const user = requireCommunityAdmin(context, item.communityId).user;
  return { item, user };
}

function allowedFor(status: ModerationContentStatus): ModerationVerdict[] {
  switch (status) {
    case "PENDING": return ["PASS", "REJECT", "HIDE", "DELETE"];
    case "PUBLISHED": return ["HIDE", "DELETE"];
    case "HIDDEN":
    case "REJECTED": return ["RESTORE", "DELETE"];
    default: return [];
  }
}

function detail(state: MockState, item: ModerationItem): ModerationItemDetail {
  const history = historyOf(state, item.type, item.id);
  const attachments = item.type === "FILE" ? [] : describeAttachments(state, currentTarget(state, item.type, item.id).target.attachments) ?? [];
  return { ...item, attachments,
    reviews: history?.reviews ?? [], audit: history?.audit ?? [], allowed: allowedFor(item.status) };
}

function requireScope(context: MockContext) {
  const { state, query } = context;
  const { user } = sessionAccount(context).account;
  const scope = query.get("communityId");
  const communityId = scope === null ? null : positiveInt(scope);
  if (communityId === null && user.role !== "ADMIN") {
    if (!state.communities.some(({ id }) => canManage(state, id, user))) throw new MockError(403, "需要社区管理权限");
  } else scopedUser(context, communityId);
  return { communityId, user };
}

function readItems(context: MockContext) {
  const { state, query } = context;
  const { communityId, user } = requireScope(context);
  const type = query.get("type");
  const status = query.get("status");
  if (type && !["POST", "COMMENT", "FILE"].includes(type)) throw new MockError(400, "内容类型无效");
  if (status && !itemStatuses.includes(status)) throw new MockError(400, "内容状态无效");
  const sectionId = query.has("sectionId") ? positiveInt(query.get("sectionId")) : null;
  const keyword = inputText(query.get("keyword") ?? "", 100, "关键词").toLowerCase();
  const targetId = query.has("targetId") ? positiveInt(query.get("targetId")) : null;
  const author = inputText(query.get("author") ?? "", 64, "作者").toLowerCase();
  const inRange = dateFilter(query);
  const scopedPosts = state.posts.filter((post) => (communityId === null || post.community.id === communityId) &&
    canManage(state, post.community.id, user) && (sectionId === null || sectionId === post.section.id));
  const ids = new Set(scopedPosts.map(({ id }) => id));
  const posts = !type || type === "POST" ? scopedPosts.map(({ id }) => contentItem(state, "POST", id)) : [];
  const comments = !type || type === "COMMENT" ? (state.comments ?? []).filter(({ postId }) => ids.has(postId)).map(({ id }) => contentItem(state, "COMMENT", id)) : [];
  const files = (!type || type === "FILE") && sectionId === null ? Object.values(state.files ?? {})
    .filter((file) => file.purpose === "DRIVE" && file.communityId && file.summary.reviewStatus &&
      (communityId === null || file.communityId === communityId) && canManage(state, file.communityId, user))
    .map(({ summary }) => contentItem(state, "FILE", summary.id)) : [];
  return paginate([...posts, ...comments, ...files].filter((row) => (!status || status === row.status) &&
    (targetId === null || row.id === targetId) &&
    (!keyword || [row.title, row.body].some(value => value?.toLowerCase().includes(keyword))) &&
    (row.author.username.toLowerCase().includes(author) || row.author.displayName.toLowerCase().includes(author)) &&
    inRange(row.createdAt)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id), query);
}

function typeOf(value: string): ModerationTargetType {
  return value === "posts" ? "POST" : value === "files" ? "FILE" : "COMMENT";
}

function savePolicy(context: MockContext) {
  const { state } = context;
  const { community } = requireCommunityAdmin(context);
  const data = fields<CommunityModerationPolicy>(context, "mode", "rules", "lowAction", "mediumAction", "highAction", "fallbackAction");
  if (!moderationModes.includes(data.mode) || !policyActions.includes(data.lowAction) ||
      (data.mediumAction !== null && !policyActions.includes(data.mediumAction)) ||
      data.highAction !== "REVIEW" || !policyActions.includes(data.fallbackAction)) {
    throw new MockError(400, "风险分流配置无效");
  }
  if (!Array.isArray(data.rules) || data.rules.length > moderationRuleLimit) throw new MockError(400, "审核规则数量无效");
  const rules = data.rules.map(rule => ({ text: requiredText(rule?.text, moderationRuleLength, "审核规则"), enabled: bool(rule?.enabled) }));
  const scope = policyScope(context);
  const policies = scope === "CLOUD" ? (state.cloudModerationPolicies ??= {}) : (state.moderationPolicies ??= {});
  return policies[community.id] = { ...data, rules };
}

function policyScope(context: MockContext) {
  const scope = context.query.get("scope") ?? "CONTENT";
  if (scope !== "CONTENT" && scope !== "CLOUD") throw new MockError(400, "审核策略范围无效");
  return scope;
}

function wordScope(context: MockContext) {
  const scope = context.params[1] === "platform" ? "platform" : positiveInt(context.params[1]);
  if (scope === "platform") requirePlatformAdmin(context);
  else requireCommunityAdmin(context, scope);
  return scope;
}

function saveWord(context: MockContext) {
  const { state, params } = context;
  const scope = wordScope(context);
  const existing = wordsOf(state, scope);
  const wordId = params[2] ? positiveInt(params[2]) : undefined;
  const previous = existing.find(({ id }) => id === wordId);
  if (wordId !== undefined && !previous) throw new MockError(404, "该作用域没有此词条");
  const { term: raw, action, enabled } = fields<SensitiveWordInput>(context, "term", "action", "enabled");
  const term = requiredText(raw, 64, "词条");
  const key = wordKey(term);
  if (!["BLOCK", "REVISE", "REVIEW"].includes(action)) throw new MockError(400, "词条处理方式无效");
  const active = bool(enabled);
  if (existing.some((word) => word.id !== wordId && wordKey(word.term) === key)) throw new MockError(409, "同一作用域已存在此词条");
  const next: SensitiveWord = { id: wordId ?? state.nextId++, term, action, enabled: active, scope: scope === "platform" ? "PLATFORM" : "COMMUNITY" };
  (state.sensitiveWords ??= {})[scope] = previous ? existing.map((word) => word.id === wordId ? next : word) : [...existing, next];
  return next;
}

export const moderationRoutes: MockRoute[] = [
  ["GET", /^\/management\/moderation$/, readItems],
  ["GET", /^\/management\/moderation\/(posts|comments)\/(\d+)\/files\/(\d+)(\/content)?$/, (context) => {
    const [, kind, itemId, fileId, content] = context.params;
    const { state } = context;
    const { item } = scopedTarget(context, typeOf(kind), positiveInt(itemId));
    const id = positiveInt(fileId);
    const { target } = currentTarget(state, item.type, item.id);
    if (!target.attachments?.some(({ fileId }) => fileId === id)) throw new MockError(404, "没有此关联附件");
    return moderationFile(context, id, Boolean(content));
  }],
  ["GET", /^\/management\/moderation\/(posts|comments|files)\/(\d+)$/, (context) => {
    const { item } = scopedTarget(context, typeOf(context.params[1]), positiveInt(context.params[2]));
    return detail(context.state, item);
  }],
  ["POST", /^\/management\/moderation\/(posts|comments|files)\/(\d+)\/review$/, (context) => {
    const { state, params } = context;
    const type = typeOf(params[1]);
    const id = positiveInt(params[2]);
    const { item, user } = scopedTarget(context, type, id);
    const { verdict, revision, reason: raw } = fields<ReviewContentInput>(context, "verdict", "revision", "reason");
    if (item.revision !== revision || !allowedFor(item.status).includes(verdict)) throw new MockError(409, "内容已有变化，请重新读取");
    let reason = requiredText(raw, 255, "处理原因");
    const stateByVerdict = { PASS: "PUBLISHED", REJECT: "REJECTED", HIDE: "HIDDEN", DELETE: "DELETED", RESTORE: "PUBLISHED" } as const;
    const history = ((state.moderationHistory ??= {})[historyKey(type, id)] ??= { audit: [], reviews: [] });
    let status: ModerationContentStatus = stateByVerdict[verdict];
    const driveFile = type === "FILE" ? state.files![id] : undefined;
    const capacityRejected = Boolean(driveFile && status === "PUBLISHED" && !mockDriveHasRoom(state, driveFile));
    if (capacityRejected) {
      status = "HIDDEN";
      reason = driveCapacityReason;
      if (driveFile?.driveError === reason) return detail(state, item);
    }
    addAudit(state, history, { source: capacityRejected ? "RULE" : "MANUAL", verdict: capacityRejected ? "HIDE" : verdict, reason, actor: { id: user.id, displayName: user.displayName },
      matches: [], modelReviewId: history.reviews.at(-1)?.id ?? null });
    history.notice = { reason, result: status };
    if (driveFile) {
      if (status === "PUBLISHED" && (driveFile.summary.reviewStatus === "HIDDEN" || driveFile.summary.reviewStatus === "REJECTED")) {
        driveFile.summary.name = reserveMockDriveFile(state, driveFile.communityId!, driveFile.driveParentId, driveFile.summary.name);
      }
      driveFile.summary.reviewStatus = status;
      driveFile.driveError = status === "HIDDEN" || status === "REJECTED" ? reason : undefined;
      if (status === "DELETED") driveFile.summary.availability = "DELETED";
      if (status === "PUBLISHED") rejectPendingDriveFiles(state, driveFile.communityId!);
      notify(state, driveFile.ownerId, { kind: "MODERATION_RESULT", title: "文件审核结果", message: reason, target: null });
      for (const message of state.channelMessages ?? []) {
        if (message.status === "PUBLISHED" && message.attachments?.some(({ fileId }) => fileId === id)) recordEvent(state, message);
      }
      return detail(state, contentItem(state, type, id));
    }
    const { target, post, comment } = currentTarget(state, type, id);
    target.status = status;
    target.updatedAt = new Date().toISOString();
    notify(state, item.author.id, { kind: "MODERATION_RESULT", title: `${type === "POST" ? "帖子" : "评论"}审核结果`,
      message: reason, target: type === "POST" ? { type: "OWN_POST", postId: id } : { type: "OWN_COMMENT", commentId: id } });
    if (type === "COMMENT" && target.status === "PUBLISHED" && "authorId" in target) notifyReply(state, target);
    if (verdict === "PASS" && target.status === "PUBLISHED") {
      const author = state.accounts.find(({ user }) => user.id === item.author.id)?.user ?? null;
      dispatchHook(state, post.community, comment ? "comment.published" : "post.published", { user: author, post, comment });
    }
    return detail(state, contentItem(state, type, id));
  }],
  ["GET", /^\/management\/communities\/(\d+)\/moderation-policy$/, (context) => policyOf(context.state, requireCommunityAdmin(context).community.id, policyScope(context))],
  ["PUT", /^\/management\/communities\/(\d+)\/moderation-policy$/, savePolicy],
  ["POST", /^\/management\/communities\/(\d+)\/moderation-policy\/preview$/, (context) => {
    const { community } = requireCommunityAdmin(context);
    const input = body<ModerationPreviewInput>(context.request);
    requiredText(input.text, 1000, "试跑内容");
    return previewSubmission(context.state, community.id, policyScope(context), input);
  }],
  ["GET", /^\/management\/sensitive-words\/(platform|\d+)$/, (context) => {
    const keyword = context.query.get("keyword")?.toLowerCase();
    const state = context.query.get("state");
    return paginate(wordsOf(context.state, wordScope(context)).filter(word => (!keyword || word.term.toLowerCase().includes(keyword)) &&
      (!state || word.enabled === (state === "enabled"))), context.query);
  }],
  ["POST", /^\/management\/sensitive-words\/(platform|\d+)$/, saveWord],
  ["PUT", /^\/management\/sensitive-words\/(platform|\d+)\/(\d+)$/, saveWord],
  ["DELETE", /^\/management\/sensitive-words\/(platform|\d+)\/(\d+)$/, (context) => {
    const scope = wordScope(context);
    const id = positiveInt(context.params[2]);
    const words = wordsOf(context.state, scope);
    if (!words.some((word) => word.id === id)) throw new MockError(404, "该作用域没有此词条");
    (context.state.sensitiveWords ??= {})[scope] = words.filter((word) => word.id !== id);
    return null;
  }],
  ["GET", /^\/management\/communities\/(\d+)\/rejected-submissions$/, (context) => {
    const { community } = requireCommunityAdmin(context);
    return paginate(context.state.rejectedSubmissions?.[community.id] ?? [], context.query);
  }],
];
