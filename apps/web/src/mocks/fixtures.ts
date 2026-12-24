import type {
  Comment, CommunityDetail, CommunityModerationPolicy, CommunityPageSchema, CommunityViewerState, ManagementRecord, ModerationAuditEntry,
  PageVersionSummary, Post, PostTag, ScheduledPostingRules, ScoreValue, SectionSummary, SensitiveWord, SpecialPostConfig, User,
  OwnMemberProfile, QaAnswer,
} from "@perfectly/contracts";
import type { MockFile } from "./files";
import type { ModerationHistory } from "./moderation-engine";
import type { MockNotification } from "./notification-events";
import type { MockFriendship } from "./social";
import type { CardGenerationAudit, Channel, ChannelGroup, ChannelMessage, CustomField, CustomFieldValue, GeneratedCardDraft, Leaderboard } from "@perfectly/contracts";
import type { CommunityAnnouncement, EventHook, HookLog } from "@perfectly/contracts";
import { makeDefaultMockChannels } from "./channel-defaults";

export const fixtureTime = "2026-11-24T08:00:00.000Z";
export const fixturePostTags: Record<number, PostTag[]> = {
  1: [
    { id: 1, name: "街巷", status: "ACTIVE" },
    { id: 2, name: "步行", status: "ACTIVE" },
    { id: 3, name: "建筑", status: "ACTIVE" },
    { id: 4, name: "交通", status: "ACTIVE" },
    { id: 5, name: "摄影", status: "ACTIVE" },
    { id: 6, name: "一日游", status: "ACTIVE" },
    { id: 7, name: "旧城", status: "DISABLED" },
  ],
  2: [
    { id: 8, name: "黑白胶片", status: "ACTIVE" },
    { id: 9, name: "冲洗", status: "ACTIVE" },
  ],
};
const fixturePasswordHash = "51459c23ca91ebce271449dd8b5c26751c99039c2ae4c628067898ca0e104039";

export interface MockAccount {
  user: User;
  passwordHash: string;
  profile?: Pick<OwnMemberProfile, "bio" | "interests" | "birthDate" | "gender" | "coverFileId" | "pinnedPostId">;
}

export interface MockPage {
  id: number;
  draft: CommunityPageSchema;
  draftGeneration?: CardGenerationAudit;
  versions: Array<{ summary: PageVersionSummary; schema: CommunityPageSchema }>;
}

export type MockComment = Omit<Comment, "author" | "replyCount" | "actions"> & { authorId: number };

export interface MockInteractionRules {
  commentsClosed?: boolean;
  memberCommentsOnly?: boolean;
  reviewComments?: boolean;
  rating?: { minScore: number; maxScore: number; allowUpdate: boolean } | null;
}

export interface MockState {
  nextId: number;
  accounts: MockAccount[];
  sessions: Record<string, { userId: number; expiresAt: number; renewable?: boolean }>;
  communities: CommunityDetail[];
  archivedSections?: SectionSummary[];
  friendships?: MockFriendship[];
  notifications?: MockNotification[];
  files?: Record<number, MockFile>;
  viewers: Record<string, CommunityViewerState>;
  posts: Post[];
  specialPosts?: Record<number, SpecialPostConfig>;
  pollVotes?: Record<number, Record<number, number[]>>;
  targetScores?: Record<number, Record<number, ScoreValue[]>>;
  qaAnswers?: Record<number, QaAnswer[]>;
  qaAccepted?: Record<number, number | null>;
  predictionVotes?: Record<number, Record<number, number>>;
  predictionResults?: Record<number, number | null>;
  predictionPublishedAt?: Record<number, string>;
  lotteryParticipants?: Record<number, number[]>;
  lotteryOutcomes?: Record<number, { outcome: "PENDING" | "DRAWN" | "CANCELLED" | "INSUFFICIENT"; winners: number[]; resultAt: string | null }>;
  comments?: MockComment[];
  ratings?: Record<number, Record<number, number>>;
  interactionRules?: Record<number, MockInteractionRules>;
  mutedCommenters?: Record<string, boolean>;
  tags?: Record<number, Array<PostTag & { mergedIntoId?: number }>>;
  scheduledRules?: Record<number, ScheduledPostingRules>;
  managementRecords?: Partial<Record<number | "platform", ManagementRecord[]>>;
  protectedUserIds?: number[];
  moderationHistory?: Record<string, ModerationHistory>;
  moderationPolicies?: Record<number, CommunityModerationPolicy>;
  cloudModerationPolicies?: Record<number, CommunityModerationPolicy>;
  sensitiveWords?: Partial<Record<number | "platform", SensitiveWord[]>>;
  rejectedSubmissions?: Record<number, ModerationAuditEntry[]>;
  pages: Record<string, MockPage>;
  cardGenerations?: Record<string, GeneratedCardDraft[]>;
  hooks?: EventHook[];
  hookLogs?: Record<number, HookLog[]>;
  publishedAnnouncements?: Record<number, Array<{ announcement: CommunityAnnouncement; actorId: number; clientRequestId: string }>>;
  channelGroups?: ChannelGroup[];
  channels?: Channel[];
  channelMessages?: ChannelMessage[];
  channelEvents?: Array<{ sequence: number; messageId: number; channelId: number }>;
  customFields?: CustomField[];
  customFieldValues?: CustomFieldValue[];
  leaderboards?: Leaderboard[];
}

export function viewerKey(communityId: number, userId: number) {
  return `${communityId}:${userId}`;
}

export function tagsIn(state: MockState, communityId: number) {
  return (state.tags ??= {})[communityId] ??= (fixturePostTags[communityId] ?? []).map((tag) => ({ ...tag }));
}

export function starterSchema(community: CommunityDetail): CommunityPageSchema {
  return {
    version: 1,
    theme: { accent: "forest" },
    cards: [
      { id: "welcome", type: "hero", title: community.name, body: community.description, action: null },
      { id: "overview", type: "stats", title: "社区概览", body: "浏览成员与帖子数据", action: null },
      { id: "join", type: "action", title: "加入讨论", body: "在社区里分享你的近况", action: "publish-post" },
    ],
  };
}

export function createFixtures(): MockState {
  const users: Array<Omit<User, "avatarUrl" | "createdAt">> = [
    { id: 1, username: "demo", displayName: "林晚", role: "USER", status: "ACTIVE" },
    { id: 2, username: "momo", displayName: "莫默", role: "USER", status: "ACTIVE" },
    { id: 3, username: "admin", displayName: "平台管理员", role: "ADMIN", status: "ACTIVE" },
    { id: 4, username: "newbie", displayName: "新朋友", role: "USER", status: "ACTIVE" },
    { id: 5, username: "pending", displayName: "待审用户", role: "USER", status: "ACTIVE" },
    { id: 6, username: "rejected", displayName: "申请被拒用户", role: "USER", status: "ACTIVE" },
    { id: 7, username: "left", displayName: "已退出用户", role: "USER", status: "ACTIVE" },
    { id: 8, username: "disabled", displayName: "受限用户", role: "USER", status: "DISABLED" },
    { id: 9, username: "removed", displayName: "已移除用户", role: "USER", status: "ACTIVE" },
  ];
  const accounts = users.map((user) => ({
    user: { ...user, avatarUrl: null, createdAt: fixtureTime },
    passwordHash: fixturePasswordHash,
  }));
  const communities: CommunityDetail[] = [
    {
      id: 1, name: "城市漫游", slug: "city-walk", description: "记录步行经过的街巷。",
      ownerId: 2, joinApprovalRequired: false, memberPostingOnly: true, status: "NORMAL",
      memberCount: 0, postCount: 0, createdAt: fixtureTime,
      sections: [
        { id: 1, communityId: 1, name: "随手分享", sortOrder: 0, description: "记录街巷里的日常见闻。" },
        {
          id: 2, communityId: 1, name: "路线推荐", sortOrder: 1, description: "分享走过的步行路线。",
          postingRules: {
            guidelines: ["写明起点、终点和大致步行时间。"],
            requiresBody: true, reviewRequired: true,
          },
        },
      ],
    },
    {
      id: 2, name: "胶片俱乐部", slug: "film-club", description: "聊聊冲洗与扫描。",
      ownerId: 1, joinApprovalRequired: true, memberPostingOnly: true, status: "NORMAL",
      memberCount: 0, postCount: 0, createdAt: fixtureTime,
      sections: [{ id: 3, communityId: 2, name: "冲洗交流", sortOrder: 0, description: "交流胶片冲洗与扫描经验。" }],
    },
  ];
  const viewers: MockState["viewers"] = {
    "1:1": { membership: { id: 101, role: "MEMBER", status: "APPROVED" }, joinRequest: null },
    "1:2": { membership: { id: 102, role: "ADMIN", status: "APPROVED" }, joinRequest: null },
    "2:1": { membership: { id: 103, role: "ADMIN", status: "APPROVED" }, joinRequest: null },
    "2:2": { membership: { id: 104, role: "MEMBER", status: "APPROVED" }, joinRequest: null },
    "2:5": {
      membership: { id: 105, role: "MEMBER", status: "PENDING" },
      joinRequest: { id: 201, status: "PENDING", createdAt: fixtureTime },
    },
    "2:6": { membership: { id: 106, role: "MEMBER", status: "REJECTED" }, joinRequest: null },
    "2:7": {
      membership: { id: 107, role: "MEMBER", status: "LEFT", exitReason: "VOLUNTARY" }, joinRequest: null,
    },
    "2:9": {
      membership: { id: 108, role: "MEMBER", status: "LEFT", exitReason: "REMOVED" }, joinRequest: null,
    },
  };
  const posts: Post[] = Array.from({ length: 26 }, (_, index) => {
    const id = index + 1;
    const { id: communityId, name, slug, sections } = communities[index === 25 ? 1 : 0];
    const { id: authorId, username, displayName, avatarUrl } = accounts[0].user;
    return {
      id,
      title: index === 25 ? "第一次自己冲洗黑白胶卷" : `城市漫游记录 ${id}`,
      body: index === 25 ? "先记录显影时间，再比较扫描结果。" : "沿着河道走过旧街，记录沿途的店铺与路标。",
      community: { id: communityId, name, slug },
      section: { id: sections[0].id, name: sections[0].name },
      author: { id: authorId, username, displayName, avatarUrl },
      postType: "NORMAL", status: "PUBLISHED",
      createdAt: id === 1 ? "2026-11-23T15:59:59.999Z" : id === 2 ? "2026-11-23T16:00:00.000Z" : fixtureTime,
      updatedAt: fixtureTime,
      tags: communityId === 2 ? fixturePostTags[2] : fixturePostTags[1].slice(0, id % 2 ? 2 : 1),
      ...(id === 24 ? { locked: true } : {}),
    };
  });
  const extraCommunities = [
    { name: "街角书架", slug: "street-bookshelf", description: "交换书单与阅读笔记。", section: "读书笔记", approval: true },
    { name: "周末厨房", slug: "weekend-kitchen", description: "分享做过的家常菜。", section: "家常食谱", approval: false },
    { name: "远足地图", slug: "hiking-map", description: "记录近郊徒步线路。", section: "徒步线路", approval: false },
    { name: "桌面植物", slug: "desk-plants", description: "记录室内植物的养护。", section: "养护记录", approval: false },
    { name: "旧站档案", slug: "old-station", description: "已停用的旧站档案。", section: "旧站记录", approval: false },
  ];
  extraCommunities.forEach(({ name, slug, description, section, approval }, index) => {
    const id = index + 3;
    communities.push({
      id, name, slug, description, ownerId: 2, joinApprovalRequired: approval, memberPostingOnly: false,
      status: id === 7 ? "FROZEN" : "NORMAL", memberCount: 0, postCount: 0, createdAt: fixtureTime,
      sections: [{ id: id + 10, communityId: id, name: section, sortOrder: 0 }],
    });
  });
  const archivedSection = { id: 50, communityId: 1, name: "旧城档案", sortOrder: 2 };
  posts.push(
    { ...posts[0], id: 50, title: "归档前的旧城记录", section: { id: 50, name: archivedSection.name } },
    { ...posts[0], id: 51, title: "已隐藏记录", body: "该内容已隐藏。", status: "HIDDEN" },
    { ...posts[0], id: 52, title: "待审核记录", body: "该内容正在审核。", status: "PENDING" },
    {
      ...posts[0], id: 53, title: "已停用社区的历史记录",
      community: { id: 7, name: "旧站档案", slug: "old-station" }, section: { id: 17, name: "旧站记录" },
    },
  );
  posts[0].tags = [...(posts[0].tags ?? []), fixturePostTags[1][6]];
  const draft = starterSchema(communities[0]);
  let channelFixtureId = 700;
  const defaultRooms = communities.map(({ id }) => makeDefaultMockChannels(id, () => channelFixtureId++));
  const customFields: CustomField[] = [
    { id: 801, communityId: 1, key: "favoriteRoute", name: "常走路线", type: "TEXT", defaultValue: null,
      description: "填写你常走的路线", visibility: "PUBLIC", editPermissions: { self: true, admin: true, hook: false }, limits: { maxLength: 100 }, required: false, active: true, createdAt: fixtureTime },
    { id: 802, communityId: 1, key: "walkCount", name: "步行次数", type: "NUMBER", defaultValue: 0,
      description: "由成员填写", visibility: "PUBLIC", editPermissions: { self: true, admin: true, hook: true }, limits: { min: 0 }, required: false, active: true, createdAt: fixtureTime },
    { id: 803, communityId: 1, key: "moderatorNote", name: "管理员备注", type: "TEXT", defaultValue: null,
      description: "由管理员填写", visibility: "PRIVATE", editPermissions: { self: false, admin: true, hook: false }, limits: {}, required: false, active: true, createdAt: fixtureTime },
  ];
  const now = new Date().toISOString();
  const customFieldValues: CustomFieldValue[] = [
    { fieldId: 801, userId: 1, value: "河岸到旧站", updatedAt: now },
    { fieldId: 802, userId: 1, value: 12, updatedAt: now },
    { fieldId: 801, userId: 2, value: "南门环线", updatedAt: now },
    { fieldId: 802, userId: 2, value: 18, updatedAt: now },
  ];
  return {
    accounts, communities, viewers, posts, archivedSections: [archivedSection], sessions: {}, nextId: 1000, protectedUserIds: [9],
    comments: [
      ...Array.from({ length: 22 }, (_, index): MockComment => ({
        id: 500 + index, postId: 25, parentId: null, authorId: index % 2 ? 1 : 2,
        body: index === 21 ? "傍晚走河边，哪段路比较安静？" : `路线讨论 ${index + 1}`,
        attachments: [], status: "PUBLISHED", createdAt: fixtureTime, updatedAt: fixtureTime,
      })),
      {
        id: 522, postId: 25, parentId: 521, authorId: 2, body: "过桥后沿河一直走，人少一些。",
        attachments: [], status: "PUBLISHED", createdAt: fixtureTime, updatedAt: fixtureTime,
      },
    ],
    ratings: { 25: { 2: 4 } },
    interactionRules: {
      22: { rating: null, commentsClosed: true },
      23: { reviewComments: true, rating: { minScore: 1, maxScore: 10, allowUpdate: false } },
      26: { memberCommentsOnly: true },
    },
    mutedCommenters: { "1:9": true },
    pages: {
      "1:home": {
        id: 301, draft, versions: [{
          schema: draft,
          summary: {
            id: 401, versionNo: 1, status: "PUBLISHED", changeSummary: "初始发布",
            createdBy: { id: 2, displayName: "莫默" }, publishedAt: fixtureTime, createdAt: fixtureTime,
          },
        }],
      },
    },
    channelGroups: defaultRooms.flatMap(({ groups }) => groups),
    channels: defaultRooms.flatMap(({ channels }) => channels), channelMessages: [], customFields, customFieldValues,
    leaderboards: [{ id: 901, communityId: 1, name: "步行次数榜", description: "按成员填写的步行次数排序。", fieldId: 802, period: "MONTH", sort: "DESC", limit: 10, active: true }],
  };
}
