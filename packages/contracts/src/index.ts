import type { SectionPostingRules } from "./management";
import type { ContentModerationNotice } from "./moderation";
import type { ScorePreview, ScoreValue, SpecialPostConfig, SpecialPostInput } from "./special-posts";
import type { CardBinding, CardGenerationAudit, CardInteraction } from "./community-cards";
export type * from "./management";
export type * from "./moderation";
export type * from "./social";
export type * from "./special-posts";
export type * from "./drive";
export type * from "./channel";
export type * from "./customization";
export type * from "./community-cards";
export type * from "./event-hooks";
export type * from "./statistics";

export type UserRole = "USER" | "ADMIN";
export type UserStatus = "ACTIVE" | "DISABLED" | "DELETED";
export type CommunityStatus = "NORMAL" | "FROZEN" | "ARCHIVED";
export type CommunityMemberRole = "ADMIN" | "MEMBER";
export type CommunityMemberStatus = "PENDING" | "APPROVED" | "REJECTED" | "LEFT";
export type SectionStatus = "NORMAL" | "ARCHIVED";
export type JoinRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type PostStatus = "PENDING" | "PUBLISHED" | "HIDDEN" | "DELETED" | "REJECTED";
export type PageVersionStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type CommunityPageAccent = "forest" | "ocean" | "amber";
export type CommunityCardType = "hero" | "notice" | "stats" | "action" | "data";
export type CommunityCardAction =
  | "publish-post"
  | "join-community"
  | "browse-posts"
  | "view-post"
  | "refresh"
  | "filter-posts";

export interface ApiEnvelope<T> {
  code: number;
  message: string;
  data: T;
  requestId?: string;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface PaginationQuery {
  page?: number;
  pageSize?: number;
}

export interface UserSummary {
  id: number;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  avatarFileId?: number | null;
}

export interface User extends UserSummary {
  role: UserRole;
  moderationRole?: "PLATFORM_ADMIN" | "COMMUNITY_ADMIN" | "USER";
  communityIds?: number[];
  status: UserStatus;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  expiresIn: number;
  user: User;
  sessionId?: string;
}

export interface LoginInput {
  username: string;
  password: string;
  autoLogin?: boolean;
}

export interface BrowserSessionInput {
  sessionId: string;
}

export interface RegisterInput extends LoginInput {
  displayName?: string;
}

export interface UpdateProfileInput {
  displayName?: string;
  avatarUrl?: string | null;
  avatarFileId?: number | null;
}

export type MemberGender = "FEMALE" | "MALE" | "OTHER";

export interface PublicMemberProfile extends UserSummary {
  bio: string | null;
  interests: string[];
  birthday: string | null;
  gender: MemberGender | null;
  coverUrl: string | null;
  coverFileId?: number | null;
  pinnedPostId: number | null;
}

export interface OwnMemberProfile extends PublicMemberProfile {
  birthDate: string | null;
}

export interface EditMemberProfileInput {
  displayName: string;
  bio: string;
  interests: string[];
  birthDate?: string | null;
  gender?: MemberGender | null;
  removeAvatar?: boolean;
  removeCover?: boolean;
}

export interface ProfilePinInput {
  postId: number | null;
}

export interface ChangePasswordInput {
  oldPassword: string;
  newPassword: string;
}

export interface SectionSummary {
  id: number;
  communityId: number;
  name: string;
  sortOrder: number;
  description?: string | null;
  postingRules?: SectionPostingRules | null;
}

export interface CommunitySummary {
  id: number;
  name: string;
  slug: string;
  description: string;
  ownerId: number;
  joinApprovalRequired: boolean;
  memberPostingOnly: boolean;
  status: CommunityStatus;
  memberCount: number;
  postCount: number;
  createdAt: string;
}

export interface CommunityDetail extends CommunitySummary {
  sections: SectionSummary[];
}

export interface ViewerMembership {
  id: number;
  role: CommunityMemberRole;
  status: CommunityMemberStatus;
  exitReason?: "VOLUNTARY" | "REMOVED";
  postingRestricted?: boolean;
}

export interface ViewerJoinRequest {
  id: number;
  status: JoinRequestStatus;
  createdAt: string;
  reason?: string | null;
  resolution?: { reason: string | null; reviewedAt: string };
}

export type CommunityPostingCapability = { allowed: true } | { allowed: false; reason: string };

export interface CommunityViewerState {
  membership: ViewerMembership | null;
  joinRequest: ViewerJoinRequest | null;
  posting?: CommunityPostingCapability;
  leave?: { allowed: boolean; reason?: string };
}

export interface JoinCommunityResult extends CommunityViewerState {}
export interface LeaveCommunityResult extends CommunityViewerState {}

export interface JoinCommunityInput {
  reason?: string;
}

export interface PostAuthor extends UserSummary {}

export interface PostCommunityRef {
  id: number;
  name: string;
  slug: string;
}

export interface PostSectionRef {
  id: number;
  name: string;
  status?: SectionStatus;
}

export interface PostInteractionSummary {
  commentCount?: number;
  rating?: RatingSummary;
}

export interface RatingSummary {
  count: number;
  average: number | null;
}

export interface PostRatingState extends RatingSummary {
  minScore: number;
  maxScore: number;
  allowUpdate: boolean;
  myScore: number | null;
  submit: InteractionPermission;
}

export interface SubmitPostRatingInput {
  score: number;
}

export interface InteractionPermission {
  allowed: boolean;
  reason?: string;
  signInRequired?: boolean;
}

export interface PostInteractionState {
  commentCount: number;
  comments: { maxBodyLength: number; create: InteractionPermission };
  rating: PostRatingState | null;
}

export type CommentStatus = "PUBLISHED" | "PENDING" | "HIDDEN" | "DELETED" | "REJECTED";

export interface CommentAttachment extends PostAttachment {}

export interface CommentPrediction {
  optionId: number;
  label: string;
}

export interface Comment {
  id: number;
  postId: number;
  parentId: number | null;
  author: UserSummary | null;
  body: string | null;
  score?: ScoreValue;
  prediction?: CommentPrediction;
  attachments: CommentAttachment[];
  liveAttachments?: ContentAttachment[];
  accepted?: boolean;
  status: CommentStatus;
  createdAt: string;
  updatedAt: string;
  replyCount: number;
  actions: { reply: boolean; edit: boolean; remove: boolean };
  moderation?: ContentModerationNotice;
}

export interface ListCommentsQuery extends PaginationQuery {
  parentId?: number;
}

export interface CreateCommentInput {
  parentId: number | null;
  body: string | null;
  attachments: PostAttachmentInput[];
  score?: ScoreValue;
  predictionOptionId?: number;
}

export type UpdateCommentInput = Pick<CreateCommentInput, "body" | "attachments">;

export interface CommentWriteResult {
  comment: Comment | null;
  commentCount: number;
}

export type UploadPurpose = "POST" | "AVATAR" | "COMMENT" | "COMMUNITY_BACKGROUND" | "DRIVE" | "CHANNEL";
export type FileKind = "IMAGE" | "VIDEO" | "AUDIO" | "FILE";
export type FileAvailability = "AVAILABLE" | "QUARANTINED" | "DELETED";
export type VideoProcessingStatus = "PENDING" | "PROCESSING" | "READY" | "FAILED";

export interface UploadPolicy {
  formats: Array<{ kind: FileKind; mimeTypes: string[]; maxBytes?: number; maxDurationSeconds?: number }>;
  allowOtherFiles?: boolean;
}

export interface FileSummary {
  id: number;
  name: string;
  mimeType: string;
  kind: FileKind;
  size: number;
  availability: FileAvailability;
  reviewStatus?: PostStatus;
  source?: "DRIVE";
  driveCommunityId?: number;
  durationSeconds?: number;
  doodle?: { reusable: boolean; originalId?: number };
  video?: { status: VideoProcessingStatus; hasPoster?: boolean; error?: string };
}

export interface UploadResult {
  file: FileSummary;
}

export interface PostAttachmentInput {
  fileId: number;
  altText?: string;
}

export interface PostAttachment extends PostAttachmentInput {
  file: FileSummary;
}

export interface PostTag {
  id: number;
  name: string;
  status: "ACTIVE" | "DISABLED";
}

export interface PostTagOptions {
  items: PostTag[];
  maxTagsPerPost: number;
}

export interface Post {
  id: number;
  title: string | null;
  body: string;
  postType: string;
  typeConfig?: SpecialPostConfig["typeConfig"];
  scorePreview?: ScorePreview;
  status: PostStatus;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  community: PostCommunityRef;
  section: PostSectionRef;
  interactionSummary?: PostInteractionSummary | null;
  liveAttachments?: ContentAttachment[];
  attachments?: PostAttachment[];
  tags?: PostTag[];
  locked?: boolean;
  moderation?: ContentModerationNotice;
}

interface CreatePostFields {
  communityId: number;
  sectionId: number;
  title?: string;
  body: string;
  attachments?: PostAttachmentInput[];
  tagIds?: number[];
}

export type CreatePostInput = CreatePostFields & (
  { postType?: "NORMAL"; typeConfig?: never } | SpecialPostInput
);

export interface UpdatePostInput {
  title?: string | null;
  body?: string;
  attachments?: PostAttachmentInput[];
  tagIds?: number[];
}

export interface ListPostsQuery extends PaginationQuery {
  authorId?: number;
  communityId?: number;
  sectionId?: number;
  keyword?: string;
  dateFrom?: string;
  dateTo?: string;
  tagIds?: number[];
}

export interface CommunityCard {
  id: string;
  type: CommunityCardType;
  title: string;
  body: string;
  action: CommunityCardAction | null;
  enabled?: boolean;
  span?: "cell" | "full";
  binding?: CardBinding;
  interaction?: CardInteraction;
}

export interface CommunityPageTheme {
  accent: CommunityPageAccent;
  backgroundFileId?: number;
  cardStyle?: "outlined" | "tinted";
}

export interface CommunityPageSchema {
  version: 1 | 2;
  layout?: "grid" | "stack";
  theme: CommunityPageTheme;
  cards: CommunityCard[];
}

export interface SavePageDraftInput {
  schema: CommunityPageSchema;
  generationId?: number;
}

export interface PublishPageInput extends SavePageDraftInput {
  changeSummary?: string;
}

export interface RollbackPageInput {
  versionId: number;
  changeSummary?: string;
}

export interface PageVersionSummary {
  id: number;
  versionNo: number;
  status: PageVersionStatus;
  changeSummary: string | null;
  createdBy: Pick<UserSummary, "id" | "displayName">;
  model?: { provider: string; name: string } | null;
  publishedAt: string | null;
  createdAt: string;
  generation?: CardGenerationAudit;
}

export interface PublishedCommunityPage {
  pageId: number;
  pageKey: string;
  versionNo: number;
  schema: CommunityPageSchema;
  publishedAt: string;
}

export interface CommunityPageDraftState {
  pageId: number | null;
  pageKey: string;
  draftSchema: CommunityPageSchema;
  published: PublishedCommunityPage | null;
  versions: PageVersionSummary[];
  draftGeneration?: CardGenerationAudit;
}

export interface CommunityPageVersionDetail {
  version: PageVersionSummary;
  schema: CommunityPageSchema;
  previous: { versionNo: number; schema: CommunityPageSchema } | null;
}


export interface Tag {
  id: number;
  name: string;
  active: boolean;
}

export interface ContentAttachment {
  id: string;
  kind: "IMAGE" | "VIDEO" | "AUDIO" | "FILE";
  url: string | null;
  available?: boolean;
  reviewStatus?: PostStatus;
  shared?: boolean;
  name: string;
  mimeType: string;
  size: number;
  duration?: number;
  doodle?: boolean;
  reusable?: boolean;
  copiedFromId?: string | null;
}

export type PostType = "NORMAL" | "POLL" | "RATING" | "LOTTERY" | "QNA" | "PREDICTION";

export interface SpecialConfigInput {
  topic?: string;
  options?: string[];
  startsAt?: string;
  endsAt?: string;
  maxChoices?: number;
  resultsAfterClose?: boolean;
  min?: number;
  max?: number;
  description?: string;
  prize?: string;
  winnerCount?: number;
  memberOnly?: boolean;
}

export interface SpecialPost {
  config: unknown;
  startsAt: string | null;
  endsAt: string | null;
  closedAt: string | null;
  cancelled: boolean;
  result: unknown;
}

export interface BackendComment {
  id: number;
  postId: number;
  authorId: number;
  parentId: number | null;
  author: UserSummary;
  body: string;
  attachments: ContentAttachment[];
  status: PostStatus;
  accepted: boolean;
  createdAt: string;
  updatedAt: string;
}


export interface UploadedFile extends ContentAttachment {
  communityId: number;
  uploaderId: number;
  status: "PROCESSING" | "READY" | "FAILED" | "DELETED";
  reviewStatus: PostStatus;
  moderationId: number;
  shared: boolean;
  error: string | null;
  createdAt: string;
  downloadUrl: string;
}

// Backend card data and frontend mock editor use different wire shapes.
export type CommunityCardDataSource = "community" | "posts" | "members" | "leaderboard" | "custom-fields";

export interface CommunityCardBinding {
  source: CommunityCardDataSource;
  query?: string;
  resourceId?: number;
  sectionId?: number;
  order?: "newest" | "oldest";
  limit?: number;
  fields?: string[];
  hideWhenEmpty?: boolean;
}

export interface BackendCommunityCard {
  id: string;
  type: CommunityCardType;
  title: string;
  body: string;
  action: CommunityCardAction | null;
  access?: "public" | "members";
  enabled?: boolean;
  binding?: CommunityCardBinding;
  actionParams?: { postId?: number; sectionId?: number };
}

export interface BackendCommunityPageSchema {
  version: 1;
  theme: {
    accent: CommunityPageAccent;
  };
  cards: BackendCommunityCard[];
  layout?: { type: "stack" | "grid"; columns: 1 | 2 | 3 };
}

export interface BackendPageVersionSummary {
  id: number;
  versionNo: number;
  status: PageVersionStatus;
  changeSummary: string | null;
  createdBy: Pick<UserSummary, "id" | "displayName">;
  model?: { provider: string; name: string } | null;
  publishedAt: string | null;
  createdAt: string;
}

export interface BackendPublishedCommunityPage {
  pageId: number;
  pageKey: string;
  versionNo: number;
  schema: BackendCommunityPageSchema;
  publishedAt: string;
}

export interface BackendCommunityPageDraftState {
  pageId: number | null;
  pageKey: string;
  draftSchema: BackendCommunityPageSchema;
  published: BackendPublishedCommunityPage | null;
  versions: BackendPageVersionSummary[];
}
