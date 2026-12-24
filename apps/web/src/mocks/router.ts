import type { Channel, PageResult, Post, User } from "@perfectly/contracts";
import type { TransportRequest } from "../services/transport";
import { viewerKey, type MockState } from "./fixtures";
import { characterCount } from "../utils/account";
import type { MediaStorage } from "./media-storage";
import type { MediaScenario } from "./files";
import type { ModerationScenario } from "./moderation-engine";

export class MockError extends Error {
  constructor(readonly status: number, message: string, readonly persist = false, readonly communityId?: number) { super(message); }
}

export interface MockContext {
  state: MockState;
  request: TransportRequest;
  query: URLSearchParams;
  params: RegExpExecArray;
  media: MediaStorage;
  mediaScenario?: MediaScenario;
  moderationScenario?: ModerationScenario;
  invalidCardGeneration?: boolean;
  persistRead?: () => void;
}

export type MockRoute = [
  TransportRequest["method"], RegExp, (context: MockContext) => unknown,
];

export function body<T>(request: TransportRequest): T {
  return (request.data ?? {}) as T;
}

export function sessionAccount({ state, request }: MockContext) {
  const token = request.headers.Authorization?.replace(/^Bearer /, "");
  const session = token ? state.sessions[token] : undefined;
  const account = session && state.accounts.find(({ user }) => user.id === session.userId);
  if (!token || !session || !account || account.user.status !== "ACTIVE") {
    throw new MockError(401, "需要登录");
  }
  if (session.expiresAt <= Date.now()) throw new MockError(401, "访问令牌已过期");
  return { account, token };
}

export function optionalViewer(context: MockContext) {
  if (!context.request.headers.Authorization) return null;
  try {
    return sessionAccount(context).account.user;
  } catch (error) {
    if (error instanceof MockError && error.status === 401) return null;
    throw error;
  }
}

export function communityById(state: MockState, id: number) {
  const community = state.communities.find((item) => item.id === id && item.status === "NORMAL");
  if (!community) throw new MockError(404, "社区不存在或已停用");
  return community;
}

export function membershipOf(state: MockState, communityId: number, userId: number) {
  return state.viewers[viewerKey(communityId, userId)]?.membership;
}

export function canReadCommunity(state: MockState, communityId: number, user: User | null) {
  return user !== null && membershipOf(state, communityId, user.id)?.status === "APPROVED";
}

export function requireCommunityContent(context: MockContext, communityId: number) {
  const user = context.request.headers.Authorization ? sessionAccount(context).account.user : null;
  if (!canReadCommunity(context.state, communityId, user)) {
    throw new MockError(403, "加入社区后才能查看社区内容", false, communityId);
  }
}

export function activeSectionOf(state: MockState, communityId: number, sectionId: number) {
  return state.communities.find(({ id, status }) => id === communityId && status === "NORMAL")
    ?.sections.find(({ id }) => id === sectionId);
}

export function archivedPostSection(state: MockState, post: Post) {
  return post.section.status === "ARCHIVED" || Boolean(state.archivedSections?.some(({ id, communityId }) =>
    id === post.section.id && communityId === post.community.id,
  ));
}

export function isPublicPost(state: MockState, post: Post) {
  return post.status === "PUBLISHED" &&
    state.communities.some(({ id, status }) => id === post.community.id && status === "NORMAL") &&
    (archivedPostSection(state, post) || Boolean(activeSectionOf(state, post.community.id, post.section.id)));
}

export function publicPost(state: MockState, id: number) {
  const post = state.posts.find((item) => item.id === id && isPublicPost(state, item));
  if (!post) throw new MockError(404, "帖子不存在或已删除");
  return post;
}

export function canManage(state: MockState, communityId: number, user: User) {
  const membership = membershipOf(state, communityId, user.id);
  const community = state.communities.find(({ id }) => id === communityId);
  return Boolean(community && (user.role === "ADMIN" || (community.status === "NORMAL" &&
    (community.ownerId === user.id || (membership?.role === "ADMIN" && membership.status === "APPROVED")))));
}

export function canEnterChannel(state: MockState, channel: Channel, user: User) {
  return canReadCommunity(state, channel.communityId, user);
}

export function positiveInt(value: unknown) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) throw new MockError(400, "参数需要为正整数");
  return number;
}

export function paginate<T>(items: T[], query: URLSearchParams): PageResult<T> {
  const page = positiveInt(query.get("page") ?? 1);
  const pageSize = positiveInt(query.get("pageSize") ?? 20);
  if (pageSize > 100) throw new MockError(400, "pageSize 不能超过 100");
  return {
    items: items.slice((page - 1) * pageSize, page * pageSize),
    total: items.length,
    page,
    pageSize,
  };
}

export function inputText(value: unknown, max: number, label: string) {
  if (typeof value !== "string" || characterCount(value) > max) {
    throw new MockError(400, `${label}需要为字符串，长度不能超过 ${max}`);
  }
  return value.trim();
}

const dayMs = 24 * 60 * 60 * 1000;

function dateStart(value: string | null) {
  if (value === null) return null;
  const utcStart = Date.parse(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(utcStart) ||
      new Date(utcStart).toISOString().slice(0, 10) !== value) {
    throw new MockError(400, "日期格式无效");
  }
  return utcStart - 8 * 60 * 60 * 1000;
}

export function dateFilter(query: URLSearchParams) {
  const start = dateStart(query.get("dateFrom"));
  const end = dateStart(query.get("dateTo"));
  if (start !== null && end !== null && start > end) throw new MockError(400, "截止日期不能早于起始日期");
  return (date: string) => {
    const time = Date.parse(date);
    return (start === null || time >= start) && (end === null || time < end + dayMs);
  };
}
