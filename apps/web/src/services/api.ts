import type {
  AuthSession, BrowserSessionInput, ChangePasswordInput, CommunityDetail, CommunityPageDraftState, CommunityPageVersionDetail,
  Comment, CommentWriteResult, CommunitySummary, CommunityViewerState, CreateCommentInput, CreatePostInput, JoinCommunityInput,
  JoinCommunityResult, LeaveCommunityResult, ListCommentsQuery, ListPostsQuery, LoginInput, PageResult, PaginationQuery,
  Post, PostInteractionState, PostRatingState, PostTagOptions, PublishedCommunityPage, PublishPageInput, RegisterInput, RollbackPageInput,
  OwnCommentStatus, SubmitPostRatingInput, UpdateCommentInput,
  GenerateCardDraftInput, GeneratedCardDraft,
  SavePageDraftInput, Tag, UpdatePostInput, UpdateProfileInput, User,
} from "@perfectly/contracts";
import { request } from "./request";
import { liveSpecialPayload, toLivePostType } from "./live-special";
import { fromLiveCommunity, fromLivePost, fromLiveTag, toLiveSearch, type LiveCommunityDetail, type LivePost } from "./live-post-contract";

export function queryString(query: object) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item));
    } else if (value !== undefined) params.set(key, String(value));
  });
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export const authApi = {
  login: (data: LoginInput) =>
    request<AuthSession>({ path: "/auth/login", method: "POST", data }),
  register: (data: RegisterInput) =>
    request<AuthSession>({ path: "/auth/register", method: "POST", data }),
  me: () => request<User>({ path: "/auth/me", auth: true }),
  logout: (data?: BrowserSessionInput) => request<null>({ path: "/auth/logout", method: "POST", data, auth: !data }),
  updateProfile: ({ displayName, avatarUrl, avatarFileId }: UpdateProfileInput) =>
    request<User>({ path: "/users/me", method: "PATCH", data: { displayName, avatarUrl, avatarFileId }, auth: true }),
  changePassword: (data: ChangePasswordInput) =>
    request<AuthSession>({ path: "/users/me/password", method: "PATCH", data, auth: true }),
};

export const communitiesApi = {
  list: (query: PaginationQuery = {}) =>
    request<PageResult<CommunitySummary>>({ path: `/communities${queryString(query)}` }),
  get: (id: number) => __MOCK_MODE__ ? request<CommunityDetail>({ path: `/communities/${id}` })
    : request<LiveCommunityDetail>({ path: `/communities/${id}` }).then(fromLiveCommunity),
  viewer: (id: number) =>
    request<CommunityViewerState>({ path: `/communities/${id}/me`, auth: true }),
  join: (id: number, data: JoinCommunityInput = {}) =>
    request<JoinCommunityResult>({ path: `/communities/${id}/join`, method: "POST", data, auth: true }),
  leave: (id: number) =>
    request<LeaveCommunityResult>({ path: `/communities/${id}/leave`, method: "POST", auth: true }),
};

export async function listAllCommunities() {
  const first = await communitiesApi.list({ page: 1, pageSize: 100 });
  const remaining = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.pageSize) - 1) },
    (_, index) => communitiesApi.list({ page: index + 2, pageSize: first.pageSize }),
  ));
  return [first, ...remaining].flatMap(({ items }) => items);
}

type PublishData<T> = T & { fileIds?: string[] };
function postRequest(options: Parameters<typeof request<Post>>[0]) {
  return __MOCK_MODE__ ? request<Post>(options) : request<LivePost>(options).then(fromLivePost);
}
function postPage(path: string, auth = false, signal?: AbortSignal) {
  return __MOCK_MODE__ ? request<PageResult<Post>>({ path, auth, signal })
    : request<PageResult<LivePost>>({ path, auth, signal }).then((result) => ({ ...result, items: result.items.map(fromLivePost) }));
}

export const postsApi = {
  author: (authorId: number, query: PaginationQuery, signal?: AbortSignal) =>
    postPage("/posts" + queryString({ ...query, authorId }), false, signal),
  list: (query: Pick<ListPostsQuery, "page" | "pageSize" | "communityId" | "sectionId"> = {}) =>
    postPage(`/posts${queryString(query)}`),
  get: (id: number, signal?: AbortSignal) => postRequest({ path: `/posts/${id}`, auth: true, signal }),
  create: (data: PublishData<CreatePostInput>) => {
    if (__MOCK_MODE__) return postRequest({ path: "/posts", method: "POST", data, auth: true });
    const { postType, typeConfig, attachments, ...fields } = data;
    const wire = postType && postType !== "NORMAL"
      ? { ...fields, postType: toLivePostType(postType), special: liveSpecialPayload(data as Exclude<CreatePostInput, { postType?: "NORMAL" }>) }
      : fields;
    return postRequest({ path: "/posts", method: "POST", data: wire, auth: true });
  },
  update: (id: number, data: PublishData<UpdatePostInput>) =>
    postRequest({ path: `/posts/${id}`, method: "PATCH", data, auth: true }),
  remove: (id: number, signal?: AbortSignal) =>
    request<null>({ path: `/posts/${id}`, method: "DELETE", auth: true, signal }),
};

export const postExtensionsAvailable = __MOCK_MODE__;

function postExtension<T>(options: Parameters<typeof request<T>>[0]) {
  if (!postExtensionsAvailable) return Promise.reject(new Error("此帖子功能尚未接入"));
  return request<T>(options);
}

export const postExtensionsApi = {
  tags: async (communityId: number): Promise<PostTagOptions> => {
    if (__MOCK_MODE__) return postExtension<PostTagOptions>({ path: `/communities/${communityId}/tags` });
    const first = await request<PageResult<Tag>>({ path: "/tags?page=1&pageSize=100" });
    const pages = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.pageSize) - 1) }, (_, index) =>
      request<PageResult<Tag>>({ path: `/tags?page=${index + 2}&pageSize=100` }),
    ));
    return { items: [first, ...pages].flatMap(({ items }) => items.map(fromLiveTag)), maxTagsPerPost: 5 };
  },
  search: (query: ListPostsQuery) =>
    postPage(`/posts${queryString(__MOCK_MODE__ ? query : toLiveSearch(query))}`),
  mine: (query: PaginationQuery) =>
    postPage(`/posts/mine${queryString(query)}`, true),
  ownDetail: (id: number, signal?: AbortSignal) =>
    postRequest({ path: `/posts/mine/${id}`, auth: true, signal }),
};

export const interactionsAvailable = true;
export const ownPostsAvailable = true;
type LiveCommentWrite<T> = T & { fileIds?: string[] };

function liveCommentWrite(data: LiveCommentWrite<CreateCommentInput | UpdateCommentInput>) {
  return {
    body: data.body ?? "",
    fileIds: data.fileIds ?? [],
    ...("parentId" in data && data.parentId !== null ? { parentId: data.parentId } : {}),
    ...("score" in data && data.score ? { score: data.score } : {}),
    ...("predictionOptionId" in data ? { predictionOptionId: data.predictionOptionId } : {}),
  };
}

export const interactionsApi = {
  mine: (query: PaginationQuery, signal: AbortSignal) =>
    request<PageResult<OwnCommentStatus>>({ path: `/comments/mine${queryString(query)}`, auth: true, signal }),
  get: (postId: number, signal: AbortSignal) =>
    request<PostInteractionState>({ path: `/posts/${postId}/interaction`, auth: true, signal }),
  comments: (postId: number, query: ListCommentsQuery, signal: AbortSignal) =>
    request<PageResult<Comment>>({ path: `/posts/${postId}/${__MOCK_MODE__ ? "comments" : "discussion"}${queryString(query)}`, auth: true, signal }),
  create: (postId: number, data: LiveCommentWrite<CreateCommentInput>, signal: AbortSignal) =>
    request<CommentWriteResult>({ path: `/posts/${postId}/comments${__MOCK_MODE__ ? "" : "?view=discussion"}`, method: "POST",
      data: __MOCK_MODE__ ? data : liveCommentWrite(data), auth: true, signal }),
  update: (id: number, data: LiveCommentWrite<UpdateCommentInput>, signal: AbortSignal) =>
    request<CommentWriteResult>({ path: `/comments/${id}${__MOCK_MODE__ ? "" : "?view=discussion"}`, method: "PATCH",
      data: __MOCK_MODE__ ? data : liveCommentWrite(data), auth: true, signal }),
  remove: (id: number, signal: AbortSignal) =>
    request<CommentWriteResult>({ path: `/comments/${id}${__MOCK_MODE__ ? "" : "?view=discussion"}`, method: "DELETE", auth: true, signal }),
  rate: async (postId: number, data: SubmitPostRatingInput, signal: AbortSignal): Promise<PostRatingState> => {
    const options = { path: `/posts/${postId}/rating`, method: "POST" as const, data, auth: true, signal };
    if (__MOCK_MODE__) return request<PostRatingState>(options);
    const { min, max, score, average, count } = await request<{ min: number; max: number; score: number; average: number | null; count: number }>(options);
    return { minScore: min, maxScore: max, myScore: score, average, count, allowUpdate: true, submit: { allowed: true } };
  },
};

function pagePath(id: number, key: string) {
  return `/communities/${id}/pages/${encodeURIComponent(key)}`;
}

export const cardsApi = {
  published: (id: number, key: string) =>
    request<PublishedCommunityPage | null>({ path: pagePath(id, key), auth: !__MOCK_MODE__ }),
  draft: (id: number, key: string) =>
    request<CommunityPageDraftState>({ path: `${pagePath(id, key)}/draft`, auth: true }),
  save: (id: number, key: string, data: SavePageDraftInput) =>
    request<CommunityPageDraftState>({ path: `${pagePath(id, key)}/draft`, method: "PUT", data, auth: true }),
  publish: (id: number, key: string, data: PublishPageInput) =>
    request<CommunityPageDraftState>({ path: `${pagePath(id, key)}/publish`, method: "POST", data, auth: true }),
  rollback: (id: number, key: string, data: RollbackPageInput) =>
    request<CommunityPageDraftState>({ path: `${pagePath(id, key)}/rollback`, method: "POST", data, auth: true }),
  generate: (id: number, key: string, data: GenerateCardDraftInput, signal: AbortSignal) =>
    request<GeneratedCardDraft>({ path: `${pagePath(id, key)}/drafts`, method: "POST", data, auth: true, signal }),
  discardGenerated: (id: number, key: string, draftId: number) =>
    request<null>({ path: `${pagePath(id, key)}/drafts/${draftId}`, method: "DELETE", auth: true }),
  version: (id: number, key: string, versionId: number) => __MOCK_MODE__
    ? request<CommunityPageVersionDetail>({ path: `${pagePath(id, key)}/versions/${versionId}`, auth: true })
    : Promise.reject(new Error("版本快照尚未接入")),
};
