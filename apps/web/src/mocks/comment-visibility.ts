import type { MockComment, MockState } from "./fixtures";

export function isReadableComment(comment: MockComment, viewerId?: number) {
  return comment.status === "PUBLISHED" || (comment.status === "PENDING" && comment.authorId === viewerId);
}

export function rootAllowsReplies(root: MockComment) {
  return root.parentId === null && (root.status === "PUBLISHED" || root.status === "DELETED");
}

export function isPublicComment(state: MockState, comment: MockComment) {
  return comment.status === "PUBLISHED" && (comment.parentId === null || Boolean(
    state.comments?.some((root) => root.id === comment.parentId && root.postId === comment.postId && rootAllowsReplies(root)),
  ));
}
