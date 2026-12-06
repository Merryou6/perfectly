export type UserRole = "USER" | "ADMIN";
export type UserStatus = "ACTIVE" | "DISABLED" | "DELETED";
export type CommunityStatus = "NORMAL" | "FROZEN" | "ARCHIVED";
export type CommunityMemberRole = "ADMIN" | "MEMBER";
export type CommunityMemberStatus = "PENDING" | "APPROVED" | "REJECTED" | "LEFT";
export type JoinRequestStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
export type PostStatus = "PENDING" | "PUBLISHED" | "HIDDEN" | "DELETED";
export type PageVersionStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export type CommunityPageAccent = "forest" | "ocean" | "amber";
export type CommunityCardType = "hero" | "notice" | "stats" | "action";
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
}

export interface UpdateProfileInput {
  displayName?: string;
  avatarUrl?: string | null;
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
}

export interface ViewerJoinRequest {
  id: number;
  status: JoinRequestStatus;
  createdAt: string;
}

export interface CommunityViewerState {
  membership: ViewerMembership | null;
  joinRequest: ViewerJoinRequest | null;
}

export interface JoinCommunityResult extends CommunityViewerState {}

export interface PostAuthor extends UserSummary {}

export interface PostCommunityRef {
  id: number;
  name: string;
  slug: string;
}

export interface PostSectionRef {
  id: number;
  name: string;
}

export interface Post {
  id: number;
  title: string | null;
  body: string;
  postType: string;
  status: PostStatus;
  createdAt: string;
  updatedAt: string;
  author: PostAuthor;
  community: PostCommunityRef;
  section: PostSectionRef;
  commentsEnabled?: boolean;
  ratingEnabled?: boolean;
  commentCount?: number;
  rating?: { average: number | null; count: number };
  tags?: Tag[];
  attachments?: ContentAttachment[];
  special?: SpecialPost | null;
}

export interface CreatePostInput {
  communityId: number;
  sectionId: number;
  title?: string;
  body?: string;
  tagIds?: number[];
  fileIds?: string[];
  commentsEnabled?: boolean;
  ratingEnabled?: boolean;
  postType?: PostType;
  special?: SpecialConfigInput;
}

export interface UpdatePostInput {
  title?: string | null;
  body?: string;
  tagIds?: number[];
  fileIds?: string[];
  commentsEnabled?: boolean;
  ratingEnabled?: boolean;
  special?: SpecialConfigInput;
}

export type CommunityCardDataSource = "community" | "posts" | "members" | "leaderboard" | "custom-fields";

export interface CommunityCardBinding {
  source: CommunityCardDataSource;
  resourceId?: number;
  sectionId?: number;
  order?: "newest" | "oldest";
  limit?: number;
  fields?: string[];
  hideWhenEmpty?: boolean;
}

export interface CommunityCard {
  id: string;
  type: CommunityCardType;
  title: string;
  body: string;
  action: CommunityCardAction | null;
  access?: "public" | "members";
  binding?: CommunityCardBinding;
  actionParams?: { postId?: number; sectionId?: number };
}

export interface CommunityPageSchema {
  version: 1;
  theme: {
    accent: CommunityPageAccent;
  };
  cards: CommunityCard[];
  layout?: { type: "stack" | "grid"; columns: 1 | 2 | 3 };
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

export interface Comment {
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
