import type {
  FriendRelationship, FriendView, NotificationKind, NotificationPage, NotificationReadResult, NotificationTarget,
  PageResult, PaginationQuery, PublicUserProfile, ReviewFriendRequestInput, SendFriendRequestInput, UserSummary,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const socialAvailable = true;

function socialRequest<T>(options: Parameters<typeof request<T>>[0]) {
  return request<T>({ ...options, auth: true });
}

interface LiveFriend extends Pick<FriendRelationship, "id" | "createdAt" | "updatedAt"> {
  requesterId: number;
  requester: UserSummary;
  recipient: UserSummary;
  status: Exclude<FriendRelationship["status"], "ACCEPTED"> | "APPROVED";
}
interface LiveProfile extends Omit<PublicUserProfile, "relationship"> {
  viewerId: number;
  relationship: LiveFriend | null;
}
interface LiveNotice {
  id: number;
  kind: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  target: NotificationTarget | null;
  targetAvailable?: boolean;
}

function adaptFriend(row: LiveFriend, viewerId: number): FriendRelationship {
  const sent = row.requesterId === viewerId;
  return { id: row.id, user: sent ? row.recipient : row.requester, direction: sent ? "OUTGOING" : "INCOMING",
    status: row.status === "APPROVED" ? "ACCEPTED" : row.status, createdAt: row.createdAt, updatedAt: row.updatedAt };
}
function adaptProfile({ viewerId, relationship, ...rest }: LiveProfile): PublicUserProfile {
  return { ...rest, relationship: relationship ? adaptFriend(relationship, viewerId) : null };
}
const noticeKinds: Record<string, NotificationKind> = {
  FRIEND_REQUEST: "FRIEND_REQUEST", FRIEND_REVIEW: "FRIEND_RESULT", JOIN_REVIEW: "JOIN_RESULT",
  NEW_COMMENT: "REPLY", MODERATION_REVIEW: "MODERATION_RESULT", MODERATION_PENDING: "MODERATION_RESULT",
  LOTTERY_RESULT: "LOTTERY_RESULT", COMMUNITY_HOOK: "COMMUNITY_HOOK",
};
const noticeTitles: Record<NotificationKind, string> = {
  FRIEND_REQUEST: "收到好友申请", FRIEND_RESULT: "好友申请结果", JOIN_REQUEST: "收到社区申请", JOIN_RESULT: "社区加入结果",
  REPLY: "帖子互动", MODERATION_RESULT: "内容审核", LOTTERY_RESULT: "抽奖结果", COMMUNITY_HOOK: "社区通知",
};
function adaptNotice(row: LiveNotice) {
  const kind = noticeKinds[row.kind] ?? "COMMUNITY_HOOK";
  return { id: row.id, kind, title: noticeTitles[kind], message: row.message, createdAt: row.createdAt, readAt: row.readAt,
    hasTarget: row.target !== null || row.targetAvailable === false };
}

export const socialApi = {
  profile: (userId: number, signal?: AbortSignal) => __MOCK_MODE__
    ? socialRequest<PublicUserProfile>({ path: `/users/${userId}/public`, signal })
    : socialRequest<LiveProfile>({ path: `/social/profiles/${userId}`, signal }).then(adaptProfile),
  findUser: (username: string, signal?: AbortSignal) => __MOCK_MODE__
    ? socialRequest<PublicUserProfile>({ path: `/users/public${queryString({ username })}`, signal })
    : socialRequest<LiveProfile>({ path: `/social/profiles/lookup${queryString({ username })}`, signal }).then(adaptProfile),
  friends: async (view: FriendView, query: PaginationQuery, signal?: AbortSignal) => {
    if (__MOCK_MODE__) return socialRequest<PageResult<FriendRelationship>>({ path: `/friends${queryString({ view, ...query })}`, signal });
    const result = await socialRequest<PageResult<LiveFriend> & { viewerId: number }>({
      path: view === "friends" ? `/friends${queryString(query)}` : `/friends/requests${queryString({ ...query, direction: view })}`, signal,
    });
    return { items: result.items.map((row) => adaptFriend(row, result.viewerId)), total: result.total, page: result.page, pageSize: result.pageSize };
  },
  requestFriend: (data: SendFriendRequestInput, signal?: AbortSignal) => __MOCK_MODE__
    ? socialRequest<FriendRelationship>({ path: "/friends/requests", method: "POST", data, signal })
    : socialRequest<LiveFriend & { viewerId: number }>({ path: "/friends/requests", method: "POST", data, signal })
      .then((row) => adaptFriend(row, row.viewerId)),
  review: (id: number, data: ReviewFriendRequestInput, signal?: AbortSignal) => __MOCK_MODE__
    ? socialRequest<FriendRelationship>({ path: `/friends/requests/${id}`, method: "PATCH", data, signal })
    : socialRequest<LiveFriend & { viewerId: number }>({ path: `/friends/requests/${id}/review`, method: "POST",
      data: { status: data.decision === "ACCEPT" ? "APPROVED" : "REJECTED" }, signal }).then((row) => adaptFriend(row, row.viewerId)),
  remove: async (userId: number, signal?: AbortSignal): Promise<FriendRelationship> => {
    if (__MOCK_MODE__) return socialRequest<FriendRelationship>({ path: `/friends/${userId}`, method: "DELETE", signal });
    const { relationship } = await socialApi.profile(userId, signal);
    if (!relationship) throw new Error("好友关系不存在");
    await socialRequest<null>({ path: `/friends/${relationship.id}`, method: "DELETE", signal });
    return { ...relationship, status: "REMOVED" };
  },
  notifications: async (query: PaginationQuery, signal?: AbortSignal): Promise<NotificationPage> => {
    if (__MOCK_MODE__) return socialRequest<NotificationPage>({ path: `/notifications${queryString(query)}`, signal });
    const { items, unread, ...page } = await socialRequest<PageResult<LiveNotice> & { unread: number }>({
      path: `/notifications${queryString(query)}`, signal,
    });
    return { ...page, unreadCount: unread, items: items.map(adaptNotice) };
  },
  unread: async (signal?: AbortSignal) => {
    if (__MOCK_MODE__) return socialRequest<{ unreadCount: number }>({ path: "/notifications/unread", signal });
    const { unread } = await socialRequest<{ unread: number }>({ path: "/notifications?pageSize=1", signal });
    return { unreadCount: unread };
  },
  read: async (id: number, signal?: AbortSignal): Promise<NotificationReadResult> => {
    const path = `/notifications/${id}/read`;
    if (__MOCK_MODE__) return socialRequest<NotificationReadResult>({ path, method: "PATCH", signal });
    await socialRequest<{ updated: number }>({ path, method: "PATCH", signal });
    const { notification, unread } = await socialRequest<{ notification: LiveNotice; unread: number }>({ path: `/notifications/${id}`, signal });
    return { notification: adaptNotice(notification), unreadCount: unread };
  },
  target: async (id: number, signal?: AbortSignal) => {
    if (__MOCK_MODE__) return socialRequest<NotificationTarget | null>({ path: `/notifications/${id}/target`, signal });
    const { notification } = await socialRequest<{ notification: LiveNotice }>({ path: `/notifications/${id}`, signal });
    return notification.target;
  },
};
