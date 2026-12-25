import type {
  CommentStatus, ContentAttachment, FileSummary, PaginationQuery, PostStatus, UserSummary,
} from "./index";

export type ModerationTargetType = "POST" | "COMMENT" | "CHANNEL_MESSAGE" | "FILE" | "COMMENT_ATTACHMENT";
export type ModerationContentStatus = PostStatus | CommentStatus;
export type ModerationRisk = "LOW" | "MEDIUM" | "HIGH";
export type ModelReviewStatus = "SUCCESS" | "TIMEOUT" | "ERROR" | "INVALID_OUTPUT" | "FALLBACK";
export type ModerationVerdict = "PASS" | "REJECT" | "HIDE" | "DELETE" | "RESTORE";
export type ModerationPolicyAction = "PASS" | "REVIEW" | "REJECT";
export type ModerationPolicyScope = "CONTENT" | "CLOUD";
export type SensitiveWordAction = "BLOCK" | "REVISE" | "REVIEW";
export type ModerationMode = "MODEL" | "PASS" | "MANUAL";
export type ModerationRule = { text: string; enabled: boolean };
export type MatchedModerationRule = { id: string; text: string };

export interface CommunityModerationPolicy {
  mode: ModerationMode;
  rules: ModerationRule[];
  lowAction: ModerationPolicyAction;
  mediumAction: ModerationPolicyAction | null;
  highAction: "REVIEW";
  fallbackAction: ModerationPolicyAction;
}

export interface ModerationPreviewInput {
  text: string;
  modelResult?: ModerationRisk | "FAILURE";
  sectionReview?: boolean;
}

export interface ModerationPreviewResult {
  action: ModerationPolicyAction | "REVISE";
  source: "WORD" | "MODEL" | "FAILURE" | "MANUAL" | "PASS" | "SECTION";
  wordHits?: number;
}

export interface SensitiveWordInput {
  term: string;
  action: SensitiveWordAction;
  enabled: boolean;
}

export interface SensitiveWord extends SensitiveWordInput {
  id: number;
  scope: "PLATFORM" | "COMMUNITY";
}

export interface ModerationQuery extends PaginationQuery {
  targetId?: number;
  keyword?: string;
  communityId?: number;
  sectionId?: number;
  author?: string;
  type?: ModerationTargetType;
  status?: ModerationContentStatus;
  dateFrom?: string;
  dateTo?: string;
}

export interface ModerationModelReview {
  id: number;
  status: ModelReviewStatus;
  risk: ModerationRisk | null;
  labels: string[];
  recommendation: ModerationPolicyAction | null;
  rationale: string | null;
  provider: string;
  modelName: string;
  modelVersion: string;
  createdAt: string;
  latencyMs: number;
  fallbackReason: string | null;
  matchedRules?: MatchedModerationRule[];
}

export interface ModerationAuditEntry {
  id: number;
  source: "RULE" | "AI" | "FALLBACK" | "MANUAL";
  verdict: ModerationVerdict | "PENDING" | "BLOCK" | "REVISE";
  reason: string;
  actor: Pick<UserSummary, "id" | "displayName"> | null;
  createdAt: string;
  modelReviewId: number | null;
  matches: Array<{ wordId: number; term: string; scope: SensitiveWord["scope"]; action: SensitiveWordAction }>;
}

export interface ModerationItem {
  type: ModerationTargetType;
  id: number;
  communityId: number;
  sectionId: number | null;
  postId: number;
  author: UserSummary;
  title: string | null;
  body: string | null;
  status: ModerationContentStatus;
  createdAt: string;
  revision: string;
}

export interface ModerationItemDetail extends ModerationItem {
  attachments: Array<{ file: FileSummary; altText?: string }>;
  liveAttachments?: ContentAttachment[];
  reviews: ModerationModelReview[];
  audit: ModerationAuditEntry[];
  allowed: ModerationVerdict[];
}

export interface ReviewContentInput {
  verdict: ModerationVerdict;
  revision: string;
  reason: string;
}

export interface ContentModerationNotice {
  reason: string;
  result: "PENDING" | "PUBLISHED" | "HIDDEN" | "REJECTED" | "DELETED";
  fallback?: boolean;
}

export interface OwnCommentStatus {
  id: number;
  postId: number;
  postTitle: string | null;
  body: string | null;
  createdAt: string;
  publicPost: boolean;
  moderation: ContentModerationNotice;
}
