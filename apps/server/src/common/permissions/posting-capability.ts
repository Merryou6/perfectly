import type { CommunityPostingCapability, CommunityStatus } from "@perfectly/contracts";
import type { AuthUser } from "../../modules/auth/current-user.decorator";

export interface PostingCommunity {
  id: number;
  ownerId: number;
  memberPostingOnly: boolean;
  status: CommunityStatus;
}

export function postingCapability(
  user: Pick<AuthUser, "role" | "sub">,
  community: PostingCommunity,
  membership: { status: string; postingRestricted: boolean } | null,
): CommunityPostingCapability {
  if (community.status !== "NORMAL") return { allowed: false, reason: "社区当前不可发布内容" };
  if (user.role === "ADMIN" || user.sub === community.ownerId) return { allowed: true };
  if (membership?.postingRestricted) return { allowed: false, reason: "你在该社区的发帖权限已受限" };
  if (community.memberPostingOnly && membership?.status !== "APPROVED") {
    return { allowed: false, reason: "加入社区后才能发布帖子" };
  }
  return { allowed: true };
}
