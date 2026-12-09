import type {
  FriendRelationship, FriendshipStatus, NotificationPage, NotificationReadResult, NotificationTarget,
  PublicUserProfile, ReviewFriendRequestInput, SendFriendRequestInput, SiteNotification, User,
} from "@perfectly/contracts";
import { fields, userSummary } from "./admin-support";
import { isPublicComment } from "./comment-visibility";
import { type MockState, viewerKey } from "./fixtures";
import { type MockNotification, notify } from "./notification-events";
import { canManage, inputText, isPublicPost, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

export interface MockFriendship {
  id: number;
  senderId: number;
  recipientId: number;
  status: FriendshipStatus;
  createdAt: string;
  updatedAt: string;
}

function activeUser(state: MockState, id: number) {
  return state.accounts.find(({ user }) => user.id === id && user.status === "ACTIVE")?.user;
}

function requireUser(state: MockState, id: number) {
  const user = activeUser(state, id);
  if (!user) throw new MockError(404, "用户不存在或账号不可用");
  return user;
}

const otherId = (row: MockFriendship, viewerId: number) => row.senderId === viewerId ? row.recipientId : row.senderId;

function relationship(state: MockState, viewerId: number, userId: number) {
  return state.friendships?.find((row) => (row.senderId === viewerId && row.recipientId === userId) ||
    (row.recipientId === viewerId && row.senderId === userId));
}

function describeFriend(row: MockFriendship, viewerId: number, other: User): FriendRelationship {
  return { id: row.id, user: userSummary(other),
    direction: row.senderId === viewerId ? "OUTGOING" : "INCOMING",
    status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

function profile(state: MockState, viewerId: number, user: User): PublicUserProfile {
  const row = relationship(state, viewerId, user.id);
  return { user: userSummary(user), isSelf: viewerId === user.id, relationship: row ? describeFriend(row, viewerId, user) : null };
}

function notificationsFor(context: MockContext) {
  const { user } = sessionAccount(context).account;
  return { user, rows: (context.state.notifications ?? []).filter(({ userId }) => userId === user.id) };
}

function describeNotification(row: MockNotification): SiteNotification {
  const { id, kind, title, message, createdAt, readAt, target } = row;
  return { id, kind, title, message, createdAt, readAt, hasTarget: target !== null };
}

function noticeById(rows: MockNotification[], rawId: string) {
  const id = positiveInt(rawId);
  const row = rows.find((entry) => entry.id === id);
  if (!row) throw new MockError(404, "没有这条通知");
  return row;
}

function unreadCount(rows: MockNotification[]) {
  return rows.filter(({ readAt }) => readAt === null).length;
}

function targetAvailable(state: MockState, user: User, target: NotificationTarget): boolean {
  if (target.type === "USER") return Boolean(activeUser(state, target.userId));
  if (target.type === "COMMUNITY" || target.type === "JOIN_REQUEST") {
    const community = state.communities.find(({ id, status }) => id === target.communityId && status === "NORMAL");
    if (!community) return false;
    if (target.type === "COMMUNITY") return true;
    return canManage(state, community.id, user) && state.accounts.some(({ user: applicant }) => {
      const row = state.viewers[viewerKey(community.id, applicant.id)]?.joinRequest;
      return row?.id === target.requestId && row.status === "PENDING" && applicant.status === "ACTIVE";
    });
  }
  if (target.type === "OWN_COMMENT") {
    return Boolean(state.comments?.some(({ id, authorId, status }) =>
      id === target.commentId && authorId === user.id && status !== "DELETED"));
  }
  const post = state.posts.find(({ id }) => id === target.postId);
  if (!post) return false;
  if (target.type === "OWN_POST") return post.author.id === user.id && post.status !== "DELETED" &&
    state.communities.some(({ id, status }) => id === post.community.id && status === "NORMAL");
  if (!isPublicPost(state, post)) return false;
  return target.commentId === undefined || Boolean(state.comments?.some((comment) =>
    comment.id === target.commentId && comment.postId === post.id && isPublicComment(state, comment)));
}

export const socialRoutes: MockRoute[] = [
  ["GET", /^\/users\/(\d+)\/public$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    return profile(state, user.id, requireUser(state, positiveInt(params[1])));
  }],
  ["GET", /^\/users\/public$/, (context) => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const username = inputText(query.get("username"), 32, "用户名");
    const target = state.accounts.find(({ user }) => user.username === username && user.status === "ACTIVE")?.user;
    if (!target) throw new MockError(404, "未找到这个用户名");
    return profile(state, user.id, target);
  }],
  ["GET", /^\/friends$/, (context) => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const view = query.get("view") ?? "friends";
    if (view !== "friends" && view !== "incoming" && view !== "outgoing") throw new MockError(400, "好友列表类型无效");
    const rows = (state.friendships ?? []).flatMap((row) => {
      if (row.senderId !== user.id && row.recipientId !== user.id) return [];
      if (view === "friends" ? row.status !== "ACCEPTED" : (view === "incoming") !== (row.recipientId === user.id)) return [];
      const other = activeUser(state, otherId(row, user.id));
      return other ? [describeFriend(row, user.id, other)] : [];
    });
    return paginate(rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id), query);
  }],
  ["POST", /^\/friends\/requests$/, (context) => {
    const { state } = context;
    const { user } = sessionAccount(context).account;
    const { userId } = fields<SendFriendRequestInput>(context, "userId");
    if (typeof userId !== "number") throw new MockError(400, "用户 ID 无效");
    const recipient = requireUser(state, positiveInt(userId));
    if (recipient.id === user.id) throw new MockError(400, "不能添加自己为好友");
    const previous = relationship(state, user.id, recipient.id);
    if (previous?.status === "PENDING" || previous?.status === "ACCEPTED") {
      throw new MockError(409, previous.status === "PENDING" ? "已有待处理的好友申请" : "你们已经是好友");
    }
    const now = new Date().toISOString();
    const row: MockFriendship = { id: state.nextId++, senderId: user.id, recipientId: recipient.id,
      status: "PENDING", createdAt: now, updatedAt: now };
    (state.friendships ??= []).unshift(row);
    notify(state, recipient.id, { kind: "FRIEND_REQUEST", title: "收到好友申请",
      message: `${user.displayName} 想添加你为好友。`, target: { type: "USER", userId: user.id } });
    return describeFriend(row, user.id, recipient);
  }],
  ["PATCH", /^\/friends\/requests\/(\d+)$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const id = positiveInt(params[1]);
    const row = state.friendships?.find((row) => row.id === id && row.recipientId === user.id);
    if (!row) throw new MockError(404, "没有这条好友申请");
    if (row.status !== "PENDING") throw new MockError(409, "这条申请已经处理");
    const { decision } = fields<ReviewFriendRequestInput>(context, "decision");
    if (decision !== "ACCEPT" && decision !== "REJECT") throw new MockError(400, "处理结果无效");
    const sender = requireUser(state, row.senderId);
    row.status = decision === "ACCEPT" ? "ACCEPTED" : "REJECTED";
    row.updatedAt = new Date().toISOString();
    notify(state, sender.id, { kind: "FRIEND_RESULT", title: "好友申请已处理",
      message: `${user.displayName} ${decision === "ACCEPT" ? "接受" : "拒绝"}了你的好友申请。`, target: { type: "USER", userId: user.id } });
    return describeFriend(row, user.id, sender);
  }],
  ["DELETE", /^\/friends\/(\d+)$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const other = requireUser(state, positiveInt(params[1]));
    const row = relationship(state, user.id, other.id);
    if (!row || (row.status !== "ACCEPTED" && row.status !== "REMOVED")) throw new MockError(404, "没有这条好友关系");
    if (row.status === "ACCEPTED") {
      row.status = "REMOVED";
      row.updatedAt = new Date().toISOString();
    }
    return describeFriend(row, user.id, other);
  }],
  ["GET", /^\/notifications$/, (context): NotificationPage => {
    const { rows } = notificationsFor(context);
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id);
    return { ...paginate(rows.map(describeNotification), context.query), unreadCount: unreadCount(rows) };
  }],
  ["GET", /^\/notifications\/unread$/, (context) => ({ unreadCount: unreadCount(notificationsFor(context).rows) })],
  ["PATCH", /^\/notifications\/(\d+)\/read$/, (context): NotificationReadResult => {
    const { rows } = notificationsFor(context);
    const row = noticeById(rows, context.params[1]);
    fields<Record<string, never>>(context);
    row.readAt ??= new Date().toISOString();
    return { notification: describeNotification(row), unreadCount: unreadCount(rows) };
  }],
  ["GET", /^\/notifications\/(\d+)\/target$/, (context) => {
    const { user, rows } = notificationsFor(context);
    const { target } = noticeById(rows, context.params[1]);
    return target && targetAvailable(context.state, user, target) ? target : null;
  }],
];
