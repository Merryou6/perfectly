import type { CommunitySummary, CommunityViewerState, User } from "@perfectly/contracts";

export function communityPosting(user: User | null, community: CommunitySummary | null, viewer: CommunityViewerState | null): { allowed: boolean; reason?: string } {
  if (!user) return { allowed: false, reason: "请登录后发帖" };
  if (community?.status !== "NORMAL") return { allowed: false, reason: "社区已停用，无法发帖" };
  if (viewer?.posting) return viewer.posting;
  if (user.role === "ADMIN" || community.ownerId === user.id) return { allowed: true };
  if (!viewer) return { allowed: false, reason: "暂时无法确认发帖权限" };
  if (viewer.membership?.postingRestricted) return { allowed: false, reason: "你在此社区已被限制发帖" };
  return !community.memberPostingOnly || viewer.membership?.status === "APPROVED"
    ? { allowed: true } : { allowed: false, reason: "加入社区后即可发布帖子" };
}
