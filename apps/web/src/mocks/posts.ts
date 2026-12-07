import type { CreatePostInput, Post, UpdatePostInput } from "@perfectly/contracts";
import { fixtureTime, type MockState } from "./fixtures";
import { describeAttachments, readAttachmentInput } from "./files";
import {
  activeSectionOf, body, canManage, communityById, inputText, membershipOf, MockError, paginate,
  positiveInt, sessionAccount, type MockContext, type MockRoute,
} from "./router";

function findPost(state: MockState, id: number): Post {
  const post = state.posts.find((item) => item.id === id && item.status === "PUBLISHED");
  if (!post) throw new MockError(404, "帖子不存在或已删除");
  communityById(state, post.community.id);
  return post;
}

function editablePost(context: MockContext) {
  const { state, params } = context;
  const { user } = sessionAccount(context).account;
  const post = findPost(state, Number(params[1]));
  if (post.author.id !== user.id && !canManage(state, post.community.id, user)) {
    throw new MockError(403, "只能管理自己发布的帖子");
  }
  return post;
}

function describePost(state: MockState, post: Post) {
  return post.attachments ? { ...post, attachments: describeAttachments(state, post.attachments) } : post;
}

function validateContent(text: string, attachments: Post["attachments"]) {
  if (!text && !attachments?.some(({ file }) => file.availability === "AVAILABLE" && file.video?.status !== "FAILED")) {
    throw new MockError(400, "请填写正文或添加至少一个可用附件");
  }
}

export const postRoutes: MockRoute[] = [
  ["GET", /^\/posts$/, ({ state, query }) => {
    const communityId = query.has("communityId") ? positiveInt(query.get("communityId")) : null;
    const sectionId = query.has("sectionId") ? positiveInt(query.get("sectionId")) : null;
    if (communityId !== null) communityById(state, communityId);
    if (sectionId !== null && !state.communities.some(({ id }) =>
      (communityId === null || id === communityId) && activeSectionOf(state, id, sectionId),
    )) throw new MockError(404, "分区不存在或已停用");
    return paginate(state.posts.filter((post) =>
      post.status === "PUBLISHED" &&
      activeSectionOf(state, post.community.id, post.section.id) &&
      (communityId === null || post.community.id === communityId) &&
      (sectionId === null || post.section.id === sectionId),
    ).sort((first, second) => second.id - first.id).map((post) => describePost(state, post)), query);
  }],
  ["GET", /^\/posts\/(\d+)$/, ({ state, params }) => {
    const post = describePost(state, findPost(state, Number(params[1])));
    if (activeSectionOf(state, post.community.id, post.section.id)) return post;
    if (state.archivedSections?.some(({ id, communityId }) =>
      id === post.section.id && communityId === post.community.id,
    )) return { ...post, section: { ...post.section, status: "ARCHIVED" } };
    throw new MockError(404, "帖子所在分区不可访问");
  }],
  ["POST", /^\/posts$/, (context) => {
    const { state, request } = context;
    const { user } = sessionAccount(context).account;
    const data = body<CreatePostInput>(request);
    const community = communityById(state, positiveInt(data.communityId));
    if (community.memberPostingOnly && !canManage(state, community.id, user) &&
        membershipOf(state, community.id, user.id)?.status !== "APPROVED") {
      throw new MockError(403, "加入社区后才能发布帖子");
    }
    const sectionId = positiveInt(data.sectionId);
    const section = activeSectionOf(state, community.id, sectionId);
    if (!section) throw new MockError(400, "分区不属于当前社区或不可用");
    const text = inputText(data.body, 20000, "帖子正文");
    const attachments = data.attachments === undefined ? undefined : readAttachmentInput(state, data.attachments, user.id);
    validateContent(text, attachments);
    const title = data.title == null ? null : inputText(data.title, 100, "标题") || null;
    const post: Post = {
      id: state.nextId++, title, body: text, postType: "NORMAL", status: "PUBLISHED",
      createdAt: fixtureTime, updatedAt: fixtureTime,
      author: {
        id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl,
        ...(user.avatarFileId !== undefined ? { avatarFileId: user.avatarFileId } : {}),
      },
      community: { id: community.id, name: community.name, slug: community.slug },
      section: { id: section.id, name: section.name },
      ...(attachments !== undefined ? { attachments } : {}),
    };
    state.posts.push(post);
    return post;
  }],
  ["PATCH", /^\/posts\/(\d+)$/, (context) => {
    const post = editablePost(context);
    const { title, body: text, attachments } = body<UpdatePostInput>(context.request);
    if (title === undefined && text === undefined && attachments === undefined) throw new MockError(400, "没有需要更新的内容");
    const nextTitle = title === undefined ? post.title : inputText(title, 100, "标题") || null;
    const nextBody = text === undefined ? post.body : inputText(text, 20000, "帖子正文");
    const nextAttachments = attachments === undefined ? describeAttachments(context.state, post.attachments)
      : readAttachmentInput(context.state, attachments, sessionAccount(context).account.user.id, post.attachments);
    validateContent(nextBody, nextAttachments);
    Object.assign(post, {
      title: nextTitle, body: nextBody, updatedAt: fixtureTime,
      ...(nextAttachments !== undefined ? { attachments: nextAttachments } : {}),
    });
    return describePost(context.state, post);
  }],
  ["DELETE", /^\/posts\/(\d+)$/, (context) => {
    editablePost(context).status = "DELETED";
    return null;
  }],
];
