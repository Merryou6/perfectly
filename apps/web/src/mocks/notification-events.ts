import type { NotificationKind, NotificationTarget } from "@perfectly/contracts";
import type { MockComment, MockState } from "./fixtures";
import { isPublicComment } from "./comment-visibility";
import { isPublicPost } from "./router";

export interface MockNotification {
  id: number;
  userId: number;
  kind: NotificationKind;
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  target: NotificationTarget | null;
}

export function notify(
  state: MockState, userId: number,
  input: Pick<MockNotification, "kind" | "title" | "message" | "target">,
) {
  const rows = state.notifications ??= [];
  rows.push({
    ...input, userId, id: (rows.at(-1)?.id ?? 0) + 1, readAt: null, createdAt: new Date().toISOString(),
  });
}

export function notifyReply(state: MockState, comment: MockComment) {
  if (comment.parentId === null || !isPublicComment(state, comment)) return;
  const root = state.comments?.find(({ id }) => id === comment.parentId);
  const post = state.posts.find(({ id }) => id === comment.postId);
  if (!root || root.authorId === comment.authorId || !post || !isPublicPost(state, post)) return;
  if (state.notifications?.some(({ kind, userId, target }) => kind === "REPLY" && userId === root.authorId &&
    target?.type === "POST" && target.commentId === comment.id)) return;
  notify(state, root.authorId, {
    kind: "REPLY", title: "收到新回复",
    message: post.title ? `有人回复了你在「${post.title}」中的评论。` : "有人回复了你的评论。",
    target: { type: "POST", postId: post.id, commentId: comment.id },
  });
}
