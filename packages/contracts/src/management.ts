import type {
  CommunityDetail, CommunityMemberRole, CommunityMemberStatus, CommunitySummary, JoinRequestStatus,
  PaginationQuery, PostTag, SectionStatus, UserSummary,
} from "./index";

export interface ManagementRecord {
  id: number;
  action: string;
  target: string;
  actor: Pick<UserSummary, "id" | "displayName">;
  reason: string | null;
  createdAt: string;
}

export interface CommunitySettingsInput {
  name: string;
  description: string;
  joinApprovalRequired: boolean;
  memberPostingOnly: boolean;
}

export type ConfigurablePostType = "NORMAL" | "POLL" | "SCORE" | "QA" | "PREDICTION" | "LOTTERY";

export interface SectionPostingRules {
  guidelines: string[];
  requiresBody?: boolean;
  reviewRequired?: boolean;
  allowedTypes?: ConfigurablePostType[];
  requiresTitle?: boolean;
}

export interface ScheduledPostingRules {
  effectiveAt: string;
  rules: SectionPostingRules;
}

export interface ManagedSection {
  id: number;
  communityId: number;
  name: string;
  sortOrder: number;
  description?: string | null;
  postingRules?: SectionPostingRules | null;
  scheduledRules?: ScheduledPostingRules | null;
  status: SectionStatus;
}

export interface SaveSectionInput {
  name: string;
  description: string;
  sortOrder: number;
  status: SectionStatus;
  rules: SectionPostingRules;
  effectiveAt: string | null;
}

export interface CommunityAdminDetail extends Omit<CommunityDetail, "sections"> {
  sections: ManagedSection[];
  tags: ManagedTag[];
}

export interface ManagedTag extends PostTag {
  usageCount: number;
  mergedIntoId?: number;
}

export type SaveTagInput = Pick<PostTag, "name" | "status">;
export interface MergeTagInput { targetId: number }

export interface ManageMemberQuery extends PaginationQuery { keyword?: string }
export interface CommunityAdminMember {
  user: UserSummary;
  role: CommunityMemberRole;
  status: CommunityMemberStatus;
  postingRestricted: boolean;
  manageable: boolean;
}

export interface ManagedJoinRequest {
  id: number;
  user: UserSummary;
  status: JoinRequestStatus;
  reason: string | null;
  createdAt: string;
  resolution?: { reason: string | null; reviewedAt: string };
}

export interface ReviewJoinInput { decision: "APPROVE" | "REJECT"; reason: string }
export interface ManageMemberInput { action: "RESTRICT" | "ALLOW" | "REMOVE"; reason: string }
export type ManagedCommunityChoice = Pick<CommunitySummary, "id" | "name" | "status">;
