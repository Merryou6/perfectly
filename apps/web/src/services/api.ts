import type {
  AuthSession, ChangePasswordInput, CommunityDetail, CommunityPageDraftState, CommunityPageVersionDetail,
  Comment, CommentWriteResult, CommunitySummary, CommunityViewerState, CreateCommentInput, CreatePostInput, JoinCommunityInput,
  JoinCommunityResult, LeaveCommunityResult, ListCommentsQuery, ListPostsQuery, LoginInput, PageResult, PaginationQuery,
  Post, PostInteractionState, PostRatingState, PostTagOptions, PublishedCommunityPage, PublishPageInput, RegisterInput, RollbackPageInput,
  OwnCommentStatus, SubmitPostRatingInput, UpdateCommentInput,
  GenerateCardDraftInput, GeneratedCardDraft,
  SavePageDraftInput, UpdatePostInput, UpdateProfileInput, User,
} from "@perfectly/contracts";
import { request } from "./request";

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
  logout: () => request<null>({ path: "/auth/logout", method: "POST", auth: true }),
  updateProfile: ({ displayName, avatarUrl, avatarFileId }: UpdateProfileInput) =>
    request<User>({ path: "/users/me", method: "PATCH", data: { displayName, avatarUrl, avatarFileId }, auth: true }),
  changePassword: (data: ChangePasswordInput) =>
    request<AuthSession>({ path: "/users/me/password", method: "PATCH", data, auth: true }),
};

export const communitiesApi = {
  list: (query: PaginationQuery = {}) =>
    request<PageResult<CommunitySummary>>({ path: `/communities${queryString(query)}` }),
  get: (id: number) => request<CommunityDetail>({ path: `/communities/${id}` }),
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

export const postsApi = {
  list: (query: Pick<ListPostsQuery, "page" | "pageSize" | "communityId" | "sectionId"> = {}) =>
    request<PageResult<Post>>({ path: `/posts${queryString(query)}` }),
  get: (id: number) => request<Post>({ path: `/posts/${id}`, auth: __MOCK_MODE__ }),
  create: (data: CreatePostInput) => {
    if (!__MOCK_MODE__ && data.postType && data.postType !== "NORMAL") return Promise.reject(new Error("特殊帖子尚未接入"));
    const { postType, typeConfig, ...fields } = data;
    return request<Post>({ path: "/posts", method: "POST", data: __MOCK_MODE__ ? data : fields, auth: true });
  },
  update: (id: number, data: UpdatePostInput) =>
    request<Post>({ path: `/posts/${id}`, method: "PATCH", data, auth: true }),
  remove: (id: number) =>
    request<null>({ path: `/posts/${id}`, method: "DELETE", auth: true }),
};

export const postExtensionsAvailable = __MOCK_MODE__;

function postExtension<T>(options: Parameters<typeof request<T>>[0]) {
  if (!postExtensionsAvailable) return Promise.reject(new Error("此帖子功能尚未接入"));
  return request<T>(options);
}

export const postExtensionsApi = {
  tags: (communityId: number) =>
    postExtension<PostTagOptions>({ path: `/communities/${communityId}/tags` }),
  search: (query: ListPostsQuery) =>
    postExtension<PageResult<Post>>({ path: `/posts${queryString(query)}` }),
  mine: (query: PaginationQuery) =>
    postExtension<PageResult<Post>>({ path: `/posts/mine${queryString(query)}`, auth: true }),
  ownDetail: (id: number) =>
    postExtension<Post>({ path: `/posts/mine/${id}`, auth: true }),
};

export const interactionsApi = {
  mine: (query: PaginationQuery, signal: AbortSignal) =>
    postExtension<PageResult<OwnCommentStatus>>({ path: `/comments/mine${queryString(query)}`, auth: true, signal }),
  get: (postId: number, signal: AbortSignal) =>
    postExtension<PostInteractionState>({ path: `/posts/${postId}/interaction`, auth: true, signal }),
  comments: (postId: number, query: ListCommentsQuery, signal: AbortSignal) =>
    postExtension<PageResult<Comment>>({ path: `/posts/${postId}/comments${queryString(query)}`, auth: true, signal }),
  create: (postId: number, data: CreateCommentInput, signal: AbortSignal) =>
    postExtension<CommentWriteResult>({ path: `/posts/${postId}/comments`, method: "POST", data, auth: true, signal }),
  update: (id: number, data: UpdateCommentInput, signal: AbortSignal) =>
    postExtension<CommentWriteResult>({ path: `/comments/${id}`, method: "PATCH", data, auth: true, signal }),
  remove: (id: number, signal: AbortSignal) =>
    postExtension<CommentWriteResult>({ path: `/comments/${id}`, method: "DELETE", auth: true, signal }),
  rate: (postId: number, data: SubmitPostRatingInput, signal: AbortSignal) =>
    postExtension<PostRatingState>({ path: `/posts/${postId}/rating`, method: "POST", data, auth: true, signal }),
};

function pagePath(id: number, key: string) {
  return `/communities/${id}/pages/${encodeURIComponent(key)}`;
}

export const cardsApi = {
  published: (id: number, key: string) =>
    request<PublishedCommunityPage | null>({ path: pagePath(id, key) }),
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
