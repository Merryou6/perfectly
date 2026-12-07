import type { CreatePostInput, Post, PostTag, PostTagOptions, SectionSummary, UpdatePostInput } from "@perfectly/contracts";
import { tagsIn, type MockState } from "./fixtures";
import { effectiveRules } from "./community-admin";
import { describeAttachments, readAttachmentInput } from "./files";
import { interactionSummary } from "./interactions";
import { isReadyAttachment } from "../utils/attachments";
import {
  activeSectionOf, archivedPostSection, body, canManage, communityById, inputText, membershipOf, MockError, paginate,
  positiveInt, publicPost, sessionAccount, type MockContext, type MockRoute,
} from "./router";

function ownPost(state: MockState, id: number, authorId: number) {
  const post = state.posts.find((item) => item.id === id && item.author.id === authorId && item.status !== "DELETED");
  if (!post) throw new MockError(404, "帖子不存在或已删除");
  communityById(state, post.community.id);
  return post;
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

function describePost(state: MockState, post: Post) {
  const detail = state.communities.find(({ id }) => id === post.community.id);
  const sectionEntry = detail?.sections.find(({ id }) => id === post.section.id) ??
    state.archivedSections?.find(({ id }) => id === post.section.id && post.community.id === detail?.id);
  const section = {
    ...post.section, name: sectionEntry?.name ?? post.section.name,
    ...(archivedPostSection(state, post) ? { status: "ARCHIVED" as const } : {}),
  };
  const tags = tagsIn(state, post.community.id);
  return {
    ...post, section, ...(post.attachments ? { attachments: describeAttachments(state, post.attachments) } : {}),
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
  if (!title && rules?.requiresTitle) throw new MockError(422, "此分区要求填写标题");
  if (!text && rules?.requiresBody) throw new MockError(422, "此分区要求填写正文");
  if (!text && !attachments?.some(({ file }) => isReadyAttachment(file))) {
    throw new MockError(400, "请填写正文或添加至少一个已就绪的附件");
  }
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

const dayMs = 24 * 60 * 60 * 1000;

function dateStart(value: string | null) {
  if (value === null) return null;
  const utcStart = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(utcStart) ||
      new Date(utcStart).toISOString().slice(0, 10) !== value) {
    throw new MockError(400, "日期格式无效");
  }
  return utcStart - 8 * 60 * 60 * 1000;
}

function postPage(state: MockState, posts: Post[], query: URLSearchParams) {
  const result = paginate(posts.sort((first, second) =>
    Date.parse(second.createdAt) - Date.parse(first.createdAt) || second.id - first.id,
  ), query);
  return { ...result, items: result.items.map((post) => describePost(state, post)) };
}

export const postRoutes: MockRoute[] = [
  ["GET", /^\/communities\/(\d+)\/tags$/, ({ state, params }) => postTagOptions(state, positiveInt(params[1]))],
  ["GET", /^\/posts$/, ({ state, query }) => {
    const communityId = query.has("communityId") ? positiveInt(query.get("communityId")) : null;
    const sectionId = query.has("sectionId") ? positiveInt(query.get("sectionId")) : null;
    if (communityId !== null) communityById(state, communityId);
    if (sectionId !== null && !state.communities.some(({ id }) =>
      (communityId === null || id === communityId) && activeSectionOf(state, id, sectionId),
    )) throw new MockError(404, "分区不存在或已停用");
    const keyword = inputText(query.get("keyword") ?? "", 100, "关键词").toLowerCase();
    const tagIds = Array.from(new Set(query.getAll("tagIds").map(positiveInt)));
    if (tagIds.length && (communityId === null ||
        !tagIds.every((id) => tagsIn(state, communityId).some((tag) => tag.id === id && tag.status === "ACTIVE")))) {
      throw new MockError(400, "请选择当前社区的可用标签");
    }
    const start = dateStart(query.get("dateFrom"));
    const end = dateStart(query.get("dateTo"));
    if (start !== null && end !== null && start > end) throw new MockError(400, "截止日期不能早于起始日期");
    return postPage(state, state.posts.filter((post) =>
      post.status === "PUBLISHED" &&
      activeSectionOf(state, post.community.id, post.section.id) &&
      (communityId === null || post.community.id === communityId) &&
      (sectionId === null || post.section.id === sectionId) &&
      (!keyword || post.title?.toLowerCase().includes(keyword) || post.body.toLowerCase().includes(keyword)) &&
      (start === null || Date.parse(post.createdAt) >= start) &&
      (end === null || Date.parse(post.createdAt) < end + dayMs) &&
      tagIds.every((id) => post.tags?.some((tag) => tag.id === id)),
    ), query);
  }],
  ["GET", /^\/posts\/mine$/, (context) => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const communityIds = new Set(state.communities.filter(({ status }) => status === "NORMAL").map(({ id }) => id));
    return postPage(state, state.posts.filter((post) =>
      post.author.id === user.id && post.status !== "DELETED" && communityIds.has(post.community.id),
    ), query);
  }],
  ["GET", /^\/posts\/mine\/(\d+)$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    return describePost(state, ownPost(state, positiveInt(params[1]), user.id));
  }],
  ["GET", /^\/posts\/(\d+)$/, ({ state, params }) => describePost(state, publicPost(state, positiveInt(params[1])))],
  ["POST", /^\/posts$/, (context) => {
    const { state } = context;
    const { user } = sessionAccount(context).account;
    const data = readFields<CreatePostInput>(context, ["communityId", "sectionId", "title", "body", "attachments", "tagIds"]);
    const community = communityById(state, positiveInt(data.communityId));
    if (membershipOf(state, community.id, user.id)?.postingRestricted) throw new MockError(403, "你在此社区已被限制发帖");
    if (community.memberPostingOnly && !canManage(state, community.id, user) &&
        membershipOf(state, community.id, user.id)?.status !== "APPROVED") {
      throw new MockError(403, "加入社区后才能发布帖子");
    }
    const sectionId = positiveInt(data.sectionId);
    const section = activeSectionOf(state, community.id, sectionId);
    if (!section) throw new MockError(400, "分区不属于当前社区或不可用");
    const text = inputText(data.body, 20000, "帖子正文").replace(/\r\n?/g, "\n");
    const attachments = data.attachments === undefined ? undefined : readAttachmentInput(state, data.attachments, user.id);
    const title = data.title == null ? null : inputText(data.title, 100, "标题") || null;
    const rules = effectiveRules(state, section);
    validateContent(rules, "NORMAL", title, text, attachments);
    const tags = data.tagIds === undefined ? undefined : selectTags(state, community.id, data.tagIds);
    const now = new Date().toISOString();
    const post: Post = {
      id: state.nextId++, title, body: text, postType: "NORMAL",
      status: rules?.reviewRequired ? "PENDING" : "PUBLISHED",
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
    return describePost(state, post);
  }],
  ["PATCH", /^\/posts\/(\d+)$/, (context) => {
    const { post, section, user } = editablePost(context);
    if (membershipOf(context.state, post.community.id, user.id)?.postingRestricted) throw new MockError(403, "你在此社区已被限制发帖");
    const { title, body: text, attachments, tagIds } =
      readFields<UpdatePostInput>(context, ["title", "body", "attachments", "tagIds"]);
    if (title === undefined && text === undefined && attachments === undefined && tagIds === undefined) {
      throw new MockError(400, "没有需要更新的内容");
    }
    const nextTitle = title === undefined ? post.title : inputText(title, 100, "标题") || null;
    const nextBody = text === undefined ? post.body : inputText(text, 20000, "帖子正文").replace(/\r\n?/g, "\n");
    const nextAttachments = attachments === undefined ? describeAttachments(context.state, post.attachments)
      : readAttachmentInput(context.state, attachments, user.id, post.attachments);
    const tags = tagIds === undefined ? post.tags : selectTags(context.state, post.community.id, tagIds, post.tags);
    const rules = effectiveRules(context.state, section);
    validateContent(rules, post.postType, nextTitle, nextBody, nextAttachments);
    Object.assign(post, {
      title: nextTitle, body: nextBody, updatedAt: new Date().toISOString(),
      status: rules?.reviewRequired ? "PENDING" : "PUBLISHED",
      ...(tags !== undefined ? { tags } : {}),
      ...(nextAttachments !== undefined ? { attachments: nextAttachments } : {}),
    });
    return describePost(context.state, post);
  }],
  ["DELETE", /^\/posts\/(\d+)$/, (context) => {
    editablePost(context).post.status = "DELETED";
    return null;
  }],
];
