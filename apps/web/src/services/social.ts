import type {
  FriendRelationship, FriendView, NotificationPage, NotificationReadResult, NotificationTarget,
  PageResult, PaginationQuery, PublicUserProfile, ReviewFriendRequestInput, SendFriendRequestInput,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const socialAvailable = __MOCK_MODE__;

function socialRequest<T>(options: Parameters<typeof request<T>>[0]) {
  return socialAvailable ? request<T>({ ...options, auth: true }) : Promise.reject(new Error("好友与通知服务尚未接入"));
}

export const socialApi = {
  profile: (userId: number, signal?: AbortSignal) =>
    socialRequest<PublicUserProfile>({ path: `/users/${userId}/public`, signal }),
  findUser: (username: string, signal?: AbortSignal) =>
    socialRequest<PublicUserProfile>({ path: `/users/public${queryString({ username })}`, signal }),
  friends: (view: FriendView, query: PaginationQuery, signal?: AbortSignal) =>
    socialRequest<PageResult<FriendRelationship>>({ path: `/friends${queryString({ view, ...query })}`, signal }),
  requestFriend: (data: SendFriendRequestInput, signal?: AbortSignal) =>
    socialRequest<FriendRelationship>({ path: "/friends/requests", method: "POST", data, signal }),
  review: (id: number, data: ReviewFriendRequestInput, signal?: AbortSignal) =>
    socialRequest<FriendRelationship>({ path: `/friends/requests/${id}`, method: "PATCH", data, signal }),
  remove: (userId: number, signal?: AbortSignal) =>
    socialRequest<FriendRelationship>({ path: `/friends/${userId}`, method: "DELETE", signal }),
  notifications: (query: PaginationQuery, signal?: AbortSignal) =>
    socialRequest<NotificationPage>({ path: `/notifications${queryString(query)}`, signal }),
  unread: (signal?: AbortSignal) =>
    socialRequest<{ unreadCount: number }>({ path: "/notifications/unread", signal }),
  read: (id: number, signal?: AbortSignal) =>
    socialRequest<NotificationReadResult>({ path: `/notifications/${id}/read`, method: "PATCH", signal }),
  target: (id: number, signal?: AbortSignal) =>
    socialRequest<NotificationTarget | null>({ path: `/notifications/${id}/target`, signal }),
};
