import type {
  AuthSession, ChangePasswordInput, CommunityDetail, CommunityPageDraftState,
  CommunitySummary, CommunityViewerState, CreatePostInput, JoinCommunityInput,
  JoinCommunityResult, LeaveCommunityResult, ListPostsQuery, LoginInput, PageResult, PaginationQuery,
  Post, PublishedCommunityPage, PublishPageInput, RegisterInput, RollbackPageInput,
  SavePageDraftInput, UpdatePostInput, UpdateProfileInput, User,
} from "@perfectly/contracts";
import { request } from "./request";

function queryString(query: PaginationQuery | ListPostsQuery) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined) params.set(key, String(value));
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

export const postsApi = {
  list: (query: ListPostsQuery = {}) =>
    request<PageResult<Post>>({ path: `/posts${queryString(query)}` }),
  get: (id: number) => request<Post>({ path: `/posts/${id}` }),
  create: (data: CreatePostInput) =>
    request<Post>({ path: "/posts", method: "POST", data, auth: true }),
  update: (id: number, data: UpdatePostInput) =>
    request<Post>({ path: `/posts/${id}`, method: "PATCH", data, auth: true }),
  remove: (id: number) =>
    request<null>({ path: `/posts/${id}`, method: "DELETE", auth: true }),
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
};
