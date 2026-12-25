import type {
  CommunityDetail, CommunityMemberRole, CommunityMemberStatus, CommunitySummary, JoinRequestStatus,
  CommunityStatus, InteractionPermission, PaginationQuery, PostTag, SectionStatus, User, UserStatus, UserSummary,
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
  /** @deprecated Posts use a fixed title requirement across sections. */
  requiresBody?: boolean;
  reviewRequired?: boolean;
  allowedTypes?: ConfigurablePostType[];
  /** @deprecated Posts use a fixed title requirement across sections. */
  requiresTitle?: boolean;
  /** @deprecated Retained for existing section rule payloads. */
  requiredFields?: string[];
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
  sortOrder?: number;
  status: SectionStatus;
  rules: SectionPostingRules;
  effectiveAt: string | null;
}

export interface ReorderSectionsInput {
  sectionIds: number[];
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

export interface PlatformUserQuery extends PaginationQuery {
  username?: string;
  displayName?: string;
  dateFrom?: string;
  dateTo?: string;
  status?: UserStatus;
}

export type UserAdminAction = "DISABLE" | "ENABLE" | "DELETE";
export interface PlatformUserDetail extends User {
  actions: Partial<Record<UserAdminAction, InteractionPermission>>;
}

export interface ChangeUserStatusInput {
  action: UserAdminAction;
  reason: string;
}

export interface PlatformCommunityQuery extends PaginationQuery {
  keyword?: string;
  status?: CommunityStatus;
}

export interface CreateCommunityInput extends CommunitySettingsInput {
  slug: string;
}

export interface PlatformCommunityDetail {
  community: CommunitySummary;
  administrators: (UserSummary & { owner: boolean; status: UserStatus })[];
}

export interface PlatformCommunityStatusInput {
  status: "NORMAL" | "FROZEN";
  reason: string;
}

export interface AppointCommunityAdminInput {
  username: string;
  action: "APPOINT" | "REVOKE";
  reason: string;
}
