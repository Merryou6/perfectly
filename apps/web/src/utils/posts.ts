import type { Post } from "@perfectly/contracts";

export function postRestriction(post: Post) {
  if (post.status === "PENDING") return "帖子正在审核，暂时无法编辑或删除。";
  if (post.status === "HIDDEN") return "帖子已隐藏，暂时无法编辑或删除。";
  if (post.locked) return "帖子已锁定，暂时无法编辑或删除。";
  if (post.section.status === "ARCHIVED") return "分区已归档，暂时无法编辑或删除。";
  return "";
}
