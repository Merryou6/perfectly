import type {
  CommunityDetail, CommunityPageSchema, CommunityViewerState, PageVersionSummary, Post, User,
} from "@perfectly/contracts";

export const fixtureTime = "2026-11-24T08:00:00.000Z";
const fixturePasswordHash = "51459c23ca91ebce271449dd8b5c26751c99039c2ae4c628067898ca0e104039";

export interface MockAccount {
  user: User;
  passwordHash: string;
}

export interface MockPage {
  id: number;
  draft: CommunityPageSchema;
  versions: Array<{ summary: PageVersionSummary; schema: CommunityPageSchema }>;
}

export interface MockState {
  nextId: number;
  accounts: MockAccount[];
  sessions: Record<string, { userId: number; expiresAt: number }>;
  communities: CommunityDetail[];
  viewers: Record<string, CommunityViewerState>;
  posts: Post[];
  pages: Record<string, MockPage>;
}

export function viewerKey(communityId: number, userId: number) {
  return `${communityId}:${userId}`;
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
        { id: 1, communityId: 1, name: "随手分享", sortOrder: 0 },
        { id: 2, communityId: 1, name: "路线推荐", sortOrder: 1 },
      ],
    },
    {
      id: 2, name: "胶片俱乐部", slug: "film-club", description: "聊聊冲洗与扫描。",
      ownerId: 1, joinApprovalRequired: true, memberPostingOnly: true, status: "NORMAL",
      memberCount: 0, postCount: 0, createdAt: fixtureTime,
      sections: [{ id: 3, communityId: 2, name: "冲洗交流", sortOrder: 0 }],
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
    "2:7": { membership: { id: 107, role: "MEMBER", status: "LEFT" }, joinRequest: null },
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
      postType: "NORMAL", status: "PUBLISHED", createdAt: fixtureTime, updatedAt: fixtureTime,
    };
  });
  const draft = starterSchema(communities[0]);
  return {
    accounts, communities, viewers, posts, sessions: {}, nextId: 1000,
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
  };
}
