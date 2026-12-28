import type { CreatePostInput, Post, PostTag, PostTagOptions, SectionSummary, SpecialPostConfig, UpdatePostInput } from "@perfectly/contracts";
import { tagsIn, type MockState } from "./fixtures";
import { effectiveRules } from "./community-admin";
import { describeAttachments, readAttachmentInput } from "./files";
import { interactionSummary } from "./interactions";
import { parseSpecialPost, scoreSummary, specialConfigText } from "./special-posts";
import { authorNotice, evaluateSubmission, recordSubmission } from "./moderation-engine";
import { canSubmitAttachment } from "../utils/attachments";
import {
  activeSectionOf, archivedPostSection, body, canManage, communityById, dateFilter, inputText, membershipOf, MockError, paginate,
  canReadCommunity, isPublicPost, optionalViewer, positiveInt, publicPost, requireCommunityContent, sessionAccount, type MockContext, type MockRoute,
} from "./router";
import { dispatchHook } from "./event-hooks";

function ownPost(state: MockState, id: number, authorId: number) {
  const post = state.posts.find((item) => item.id === id && item.author.id === authorId && ownedStatus(state, item));
  if (!post) throw new MockError(404, "帖子不存在或已删除");
  communityById(state, post.community.id);
  return post;
}

function ownedStatus(state: MockState, post: Post) {
  return post.status !== "DELETED" || authorNotice(state, "POST", post.id)?.result === "DELETED";
}

function describeOwnedPost(state: MockState, post: Post, includeConfig = true) {
  const moderation = authorNotice(state, "POST", post.id);
  const result = describePost(state, post, includeConfig && post.status !== "DELETED");
  if (post.status === "DELETED") return { ...result, body: "", attachments: [], tags: [], moderation };
  return { ...result, ...(moderation ? { moderation } : {}) };
}

function describeSubmission(state: MockState, post: Post) {
  const notice = authorNotice(state, "POST", post.id);
  return post.status === "PUBLISHED" && !notice?.fallback
    ? describePost(state, post) : describeOwnedPost(state, post);
}

function editablePost(context: MockContext) {
  const { state, params } = context;
  const { user } = sessionAccount(context).account;
  const post = state.posts.find((item) => item.id === Number(params[1]) && item.status !== "DELETED");
  if (!post) throw new MockError(404, "帖子不存在或已删除");
  if (post.author.id !== user.id) throw new MockError(403, "只能管理自己发布的帖子");
  communityById(state, post.community.id);
  const section = activeSectionOf(state, post.community.id, post.section.id);
  if (!section || post.status !== "PUBLISHED" || post.locked) throw new MockError(409, "帖子当前不能编辑或删除");
  return { post, section, user };
}

function describePost(state: MockState, post: Post, includeConfig = true) {
  const detail = state.communities.find(({ id }) => id === post.community.id);
  const sectionEntry = detail?.sections.find(({ id }) => id === post.section.id) ??
    state.archivedSections?.find(({ id }) => id === post.section.id && post.community.id === detail?.id);
  const section = {
    ...post.section, name: sectionEntry?.name ?? post.section.name,
    ...(archivedPostSection(state, post) ? { status: "ARCHIVED" as const } : {}),
  };
  const tags = tagsIn(state, post.community.id);
  const typeConfig = includeConfig ? state.specialPosts?.[post.id]?.typeConfig : undefined;
  const special = state.specialPosts?.[post.id];
  const score = post.status === "PUBLISHED" && special?.postType === "SCORE" ? scoreSummary(state, post.id, special.typeConfig) : undefined;
  return {
    ...post, section, ...(post.attachments ? { attachments: describeAttachments(state, post.attachments, post.community.id) } : {}),
    ...(typeConfig ? { typeConfig } : {}),
    ...(score && special?.postType === "SCORE" ? { scorePreview: {
      participants: score.participants, targets: special.typeConfig.targets.map(({ id, label }) => {
        const result = score.targets.find(({ targetId }) => targetId === id);
        return { id, label, count: result?.count ?? 0, average: result?.average ?? null };
      }),
    } } : {}),
    ...(detail ? { community: { id: detail.id, name: detail.name, slug: detail.slug } } : {}),
    ...(post.tags ? { tags: post.tags.map((tag) => {
      const current = tags.find(({ id }) => id === tag.id) ?? tag;
      return { id: current.id, name: current.name, status: current.status };
    }) } : {}),
    ...(post.status === "PUBLISHED" ? { interactionSummary: interactionSummary(state, post) } : {}),
  };
}

function validateContent(rules: SectionSummary["postingRules"], type: string, title: string | null, text: string, attachments: Post["attachments"]) {
  if (rules?.allowedTypes && !rules.allowedTypes.some((item) => item === type)) throw new MockError(422, "此分区不允许发布该类型的帖子");
  const hasReadyAttachment = attachments?.some(({ file }) => canSubmitAttachment(file));
  if (!text && !hasReadyAttachment) {
    throw new MockError(400, "请填写正文或添加至少一个已就绪的附件");
  }
  if (!title) throw new MockError(400, "请填写标题");
}

function postTagOptions(state: MockState, id: number): PostTagOptions {
  communityById(state, id);
  return { items: tagsIn(state, id).filter(({ status }) => status === "ACTIVE"), maxTagsPerPost: 5 };
}

function selectTags(state: MockState, id: number, values: unknown, previous: PostTag[] = []) {
  if (!Array.isArray(values) || values.some((value) => typeof value !== "number")) {
    throw new MockError(400, "标签格式无效");
  }
  const selected = Array.from(new Set(values.map(positiveInt)));
  const { items, maxTagsPerPost } = postTagOptions(state, id);
  if (selected.length > maxTagsPerPost) throw new MockError(400, `最多选择 ${maxTagsPerPost} 个标签`);
  return selected.map((tagId) => {
    const tag = items.find(({ id }) => id === tagId) ?? previous.find(({ id }) => id === tagId);
    if (!tag) throw new MockError(400, "标签已停用或不属于当前社区");
    return tag;
  });
}

function readFields<T extends object>(context: MockContext, allowed: Array<keyof T>) {
  const data = body<T>(context.request);
  if (typeof data !== "object" || Array.isArray(data) || Object.keys(data).some((key) => !allowed.includes(key as keyof T))) {
    throw new MockError(400, "包含不可写入的帖子字段");
  }
  return data;
}

function postPage(state: MockState, posts: Post[], query: URLSearchParams, owned = false) {
  const result = paginate(posts.sort((first, second) =>
    Date.parse(second.createdAt) - Date.parse(first.createdAt) || second.id - first.id,
  ), query);
  return { ...result, items: result.items.map((post) => owned ? describeOwnedPost(state, post) : describePost(state, post)) };
}

function moderationText(title: string | null, text: string, special?: SpecialPostConfig) {
  return [title, text, ...specialConfigText(special)].filter(Boolean).join("\n");
}

export const postRoutes: MockRoute[] = [
  ["GET", /^\/communities\/(\d+)\/tags$/, ({ state, params }) => postTagOptions(state, positiveInt(params[1]))],
  ["POST", /^\/communities\/(\d+)\/tags$/, (context) => {
    const { state, params } = context;
    sessionAccount(context);
    const communityId = positiveInt(params[1]);
    communityById(state, communityId);
    const { name: raw } = readFields<{ name?: string }>(context, ["name"]);
    const name = typeof raw === "string" ? raw.replace(/[\r\n\t]+/g, " ").trim() : "";
    if (!name) throw new MockError(400, "标签名称不能为空");
    if (name.length > 40) throw new MockError(400, "标签名称不能超过 40 个字符");
    const list = tagsIn(state, communityId);
    const existing = list.find((item) => item.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (existing.status !== "ACTIVE") throw new MockError(400, "该标签已被停用，无法使用");
      return existing;
    }
    const created: PostTag = { id: state.nextId++, name, status: "ACTIVE" };
    state.tags = { ...(state.tags ?? {}), [communityId]: [...list, created] };
    return created;
  }],
  ["GET", /^\/posts$/, (context) => {
    const { state, query } = context;
    const viewer = optionalViewer(context);
    const authorId = query.has("authorId") ? positiveInt(query.get("authorId")) : null;
    const communityId = query.has("communityId") ? positiveInt(query.get("communityId")) : null;
    const sectionId = query.has("sectionId") ? positiveInt(query.get("sectionId")) : null;
    if (communityId !== null) {
      communityById(state, communityId);
      requireCommunityContent(context, communityId);
    }
    if (sectionId !== null && !state.communities.some(({ id }) =>
      (communityId === null || id === communityId) && activeSectionOf(state, id, sectionId),
    )) throw new MockError(404, "分区不存在或已停用");
    const keyword = inputText(query.get("keyword") ?? "", 100, "关键词").toLowerCase();
    const tagIds = Array.from(new Set(query.getAll("tagIds").map(positiveInt)));
    if (tagIds.length && (communityId === null ||
        !tagIds.every((id) => tagsIn(state, communityId).some((tag) => tag.id === id && tag.status === "ACTIVE")))) {
      throw new MockError(400, "请选择当前社区的可用标签");
    }
    const inRange = dateFilter(query);
    return postPage(state, state.posts.filter((post) =>
      post.status === "PUBLISHED" &&
      canReadCommunity(state, post.community.id, viewer) &&
      (authorId === null ? activeSectionOf(state, post.community.id, post.section.id) :
        post.author.id === authorId && isPublicPost(state, post) && state.accounts.some(({ user }) => user.id === authorId && user.status === "ACTIVE")) &&
      (communityId === null || post.community.id === communityId) &&
      (sectionId === null || post.section.id === sectionId) &&
      (!keyword || post.title?.toLowerCase().includes(keyword) || post.body.toLowerCase().includes(keyword)) &&
      inRange(post.createdAt) &&
      tagIds.every((id) => post.tags?.some((tag) => tag.id === id)),
    ), query);
  }],
  ["GET", /^\/posts\/mine$/, (context) => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const communityIds = new Set(state.communities.filter(({ status }) => status === "NORMAL").map(({ id }) => id));
    return postPage(state, state.posts.filter((post) =>
      post.author.id === user.id && ownedStatus(state, post) && communityIds.has(post.community.id) && canReadCommunity(state, post.community.id, user),
    ), query, true);
  }],
  ["GET", /^\/posts\/mine\/(\d+)$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const post = ownPost(state, positiveInt(params[1]), user.id);
    requireCommunityContent(context, post.community.id);
    return describeOwnedPost(state, post);
  }],
  ["GET", /^\/posts\/(\d+)$/, (context) => {
    const { state, params } = context;
    const post = publicPost(state, positiveInt(params[1]));
    requireCommunityContent(context, post.community.id);
    const event = { user: optionalViewer(context), post };
    const before = state.nextId;
    const reason = dispatchHook(state, post.community, "post.beforeView", event);
    if (reason) throw new MockError(403, reason, true);
    const result = describePost(state, post);
    dispatchHook(state, post.community, "post.viewed", event);
    if (state.nextId !== before) context.persistRead?.();
    return result;
  }],
  ["POST", /^\/posts$/, (context) => {
    const { state } = context;
    const { user } = sessionAccount(context).account;
    const data = readFields<CreatePostInput>(context, ["communityId", "sectionId", "title", "body", "attachments", "tagIds", "postType", "typeConfig"]);
    const community = communityById(state, positiveInt(data.communityId));
    requireCommunityContent(context, community.id);
    if (membershipOf(state, community.id, user.id)?.postingRestricted) throw new MockError(403, "你在此社区已被限制发帖");
    const sectionId = positiveInt(data.sectionId);
    const section = activeSectionOf(state, community.id, sectionId);
    if (!section) throw new MockError(400, "分区不属于当前社区或不可用");
    const text = inputText(data.body, 20000, "帖子正文").replace(/\r\n?/g, "\n");
    const attachments = data.attachments === undefined ? undefined : readAttachmentInput(state, data.attachments, user.id, { communityId: community.id, purpose: "POST" });
    const title = data.title == null ? null : inputText(data.title, 100, "标题") || null;
    const rules = effectiveRules(state, section);
    const tags = data.tagIds === undefined ? undefined : selectTags(state, community.id, data.tagIds);
    validateContent(rules, data.postType ?? "NORMAL", title, text, attachments);
    const special = parseSpecialPost(data);
    const evaluation = evaluateSubmission(state, community.id, moderationText(title, text, special),
      Boolean(rules?.reviewRequired), context.moderationScenario);
    const now = new Date().toISOString();
    const post: Post = {
      id: state.nextId++, title, body: text, postType: special?.postType ?? "NORMAL",
      status: evaluation.result,
      createdAt: now, updatedAt: now,
      author: {
        id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
        ...(user.avatarFileId !== undefined ? { avatarFileId: user.avatarFileId } : {}),
      },
      community: { id: community.id, name: community.name, slug: community.slug },
      section: { id: section.id, name: section.name },
      ...(attachments !== undefined ? { attachments } : {}),
      ...(tags !== undefined ? { tags } : {}),
    };
    state.posts.push(post);
    if (special) (state.specialPosts ??= {})[post.id] = special;
    recordSubmission(state, "POST", post.id, evaluation);
    if (post.status === "PUBLISHED") dispatchHook(state, post.community, "post.published", { user, post });
    return describeSubmission(state, post);
  }],
  ["PATCH", /^\/posts\/(\d+)$/, (context) => {
    const { post, section, user } = editablePost(context);
    requireCommunityContent(context, post.community.id);
    if (membershipOf(context.state, post.community.id, user.id)?.postingRestricted) throw new MockError(403, "你在此社区已被限制发帖");
    const { title, body: text, attachments, tagIds } =
      readFields<UpdatePostInput>(context, ["title", "body", "attachments", "tagIds"]);
    if (title === undefined && text === undefined && attachments === undefined && tagIds === undefined) {
      throw new MockError(400, "没有需要更新的内容");
    }
    const nextTitle = title === undefined ? post.title : inputText(title, 100, "标题") || null;
    const nextBody = text === undefined ? post.body : inputText(text, 20000, "帖子正文").replace(/\r\n?/g, "\n");
    const nextAttachments = attachments === undefined ? describeAttachments(context.state, post.attachments, post.community.id)
      : readAttachmentInput(context.state, attachments, user.id, { communityId: post.community.id, purpose: "POST" }, post.attachments);
    const tags = tagIds === undefined ? post.tags : selectTags(context.state, post.community.id, tagIds, post.tags);
    const rules = effectiveRules(context.state, section);
    validateContent(rules, post.postType, nextTitle, nextBody, nextAttachments);
    const evaluation = evaluateSubmission(context.state, post.community.id,
      moderationText(nextTitle, nextBody, context.state.specialPosts?.[post.id]),
      Boolean(rules?.reviewRequired), context.moderationScenario);
    Object.assign(post, {
      title: nextTitle, body: nextBody, updatedAt: new Date().toISOString(),
      status: evaluation.result,
      ...(tags !== undefined ? { tags } : {}),
      ...(nextAttachments !== undefined ? { attachments: nextAttachments } : {}),
    });
    recordSubmission(context.state, "POST", post.id, evaluation);
    return describeSubmission(context.state, post);
  }],
  ["DELETE", /^\/posts\/(\d+)$/, (context) => {
    editablePost(context).post.status = "DELETED";
    return null;
  }],
];
