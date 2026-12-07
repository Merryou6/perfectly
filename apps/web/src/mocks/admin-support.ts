import type { CommunityDetail, CommunitySummary, ManagementRecord, User } from "@perfectly/contracts";
import { viewerKey, type MockState } from "./fixtures";
import { body, canManage, inputText, MockError, positiveInt, sessionAccount, type MockContext } from "./router";

export function accessibleCommunity(state: MockState, id: number) {
  const community = state.communities.find((row) => row.id === id);
  if (!community) throw new MockError(404, "社区不存在");
  return community;
}

export function requireCommunityAdmin(context: MockContext, id = positiveInt(context.params[1])) {
  const { user } = sessionAccount(context).account;
  const community = accessibleCommunity(context.state, id);
  if (!canManage(context.state, id, user)) throw new MockError(403, "没有此社区的管理权限");
  return { user, community };
}

export function requirePlatformAdmin(context: MockContext) {
  const { user } = sessionAccount(context).account;
  if (user.role !== "ADMIN") throw new MockError(403, "只有平台管理员可以访问");
  return user;
}

export function fields<T extends object>(context: MockContext, ...keys: Array<keyof T>): T {
  const value = body<T>(context.request);
  if (typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== keys.length ||
      !keys.every((key) => Object.prototype.hasOwnProperty.call(value, key))) {
    throw new MockError(400, "提交字段无效");
  }
  return value;
}

export function bool(value: unknown) {
  if (typeof value !== "boolean") throw new MockError(400, "开关值无效");
  return value;
}

export function requiredText(value: unknown, max: number, label: string) {
  const text = inputText(value, max, label);
  if (!text) throw new MockError(400, `${label}不能为空`);
  return text;
}

export function recordAction(
  state: MockState, scope: number | "platform", user: User, action: string, target: string, reason: string | null = null,
) {
  const record: ManagementRecord = {
    id: state.nextId++, action, target, reason, createdAt: new Date().toISOString(),
    actor: { id: user.id, displayName: user.displayName },
  };
  ((state.managementRecords ??= {})[scope] ??= []).unshift(record);
}

export function summarizeCommunity(state: MockState, community: CommunityDetail): CommunitySummary {
  const { sections, ...summary } = community;
  return {
    ...summary,
    memberCount: state.accounts.filter(({ user }) => state.viewers[viewerKey(community.id, user.id)]?.membership?.status === "APPROVED").length,
    postCount: state.posts.filter((post) => post.community.id === community.id && post.status === "PUBLISHED" &&
      sections.some(({ id }) => post.section.id === id)).length,
  };
}

export function userSummary({ id, username, displayName, avatarUrl, avatarFileId }: User) {
  return { id, username, displayName, avatarUrl, ...(avatarFileId === undefined ? {} : { avatarFileId }) };
}
