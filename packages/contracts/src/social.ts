import type { PageResult, UserSummary } from "./index";

export type FriendshipStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "REMOVED";

export interface FriendRelationship {
  id: number;
  user: UserSummary;
  direction: "INCOMING" | "OUTGOING";
  status: FriendshipStatus;
  createdAt: string;
  updatedAt: string;
}

export interface PublicUserProfile {
  user: UserSummary;
  isSelf: boolean;
  relationship: FriendRelationship | null;
}

export type FriendView = "friends" | "incoming" | "outgoing";
export interface SendFriendRequestInput { userId: number }
export interface ReviewFriendRequestInput { decision: "ACCEPT" | "REJECT" }

export type NotificationKind = "FRIEND_REQUEST" | "FRIEND_RESULT" | "JOIN_REQUEST" | "JOIN_RESULT" |
  "REPLY" | "MODERATION_RESULT" | "LOTTERY_RESULT" | "COMMUNITY_HOOK";

export type NotificationTarget =
  | { type: "USER"; userId: number }
  | { type: "COMMUNITY"; communityId: number }
  | { type: "JOIN_REQUEST"; communityId: number; requestId: number }
  | { type: "POST"; postId: number; commentId?: number }
  | { type: "OWN_POST"; postId: number }
  | { type: "OWN_COMMENT"; commentId: number };

export interface SiteNotification {
  id: number;
  kind: NotificationKind;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  hasTarget: boolean;
}

export interface NotificationPage extends PageResult<SiteNotification> {
  unreadCount: number;
}

export interface NotificationReadResult {
  notification: SiteNotification;
  unreadCount: number;
}
