import type {
  AppointCommunityAdminInput, ChangeUserStatusInput, CreateCommunityInput, PlatformCommunityDetail,
  PlatformCommunityStatusInput, PlatformUserDetail, User,
} from "@perfectly/contracts";
import { accessibleCommunity, fields, recordAction, requirePlatformAdmin, requiredText, summarizeCommunity, userSummary } from "./admin-support";
import { checkCommunityName } from "./community-admin";
import { viewerKey, type MockState } from "./fixtures";
import { makeDefaultMockChannels } from "./channel-defaults";
import { dateFilter, inputText, MockError, paginate, positiveInt, type MockContext, type MockRoute } from "./router";

function accountById(state: MockState, id: number) {
  const account = state.accounts.find(({ user }) => user.id === id);
  if (!account) throw new MockError(404, "账号不存在");
  return account;
}

function describeUser(state: MockState, user: User, actorId: number): PlatformUserDetail {
  const actions: PlatformUserDetail["actions"] = {};
  if (user.status === "DELETED") return { ...user, actions };
  if (user.status === "DISABLED") actions.ENABLE = { allowed: true };
  const protectedReason = state.protectedUserIds?.includes(user.id) ? "关键账号受保护"
    : user.role === "ADMIN" && user.status === "ACTIVE" &&
      state.accounts.filter((row) => row.user.role === "ADMIN" && row.user.status === "ACTIVE").length === 1
      ? "不能停用或删除最后一位可用的平台管理员"
      : actorId === user.id ? "不能处置当前登录账号"
      : state.communities.some(({ ownerId }) => ownerId === user.id) ? "请先移交所拥有的社区" : "";
  const destructive = protectedReason ? { allowed: false, reason: protectedReason } : { allowed: true };
  if (user.status === "ACTIVE") actions.DISABLE = destructive;
  actions.DELETE = destructive;
  return { ...user, actions };
}

function describeCommunity(state: MockState, id: number): PlatformCommunityDetail {
  const community = accessibleCommunity(state, id);
  const administrators = state.accounts.flatMap(({ user }) => {
    const member = state.viewers[viewerKey(id, user.id)]?.membership;
    const owner = user.id === community.ownerId;
    return owner || (member?.role === "ADMIN" && member.status === "APPROVED") ? [{ ...userSummary(user), owner, status: user.status }] : [];
  });
  return { community: summarizeCommunity(state, community), administrators };
}

function platformRecords(context: MockContext) {
  requirePlatformAdmin(context);
  return paginate(context.state.managementRecords?.platform ?? [], context.query);
}

export const platformAdminRoutes: MockRoute[] = [
  ["GET", /^\/management\/platform\/records$/, platformRecords],
  ["GET", /^\/management\/platform\/users$/, (context) => {
    const actor = requirePlatformAdmin(context);
    const { state, query } = context;
    const username = inputText(query.get("username") ?? "", 32, "用户名").toLowerCase();
    const displayName = inputText(query.get("displayName") ?? "", 32, "昵称").toLowerCase();
    const status = query.get("status");
    if (status && !["ACTIVE", "DISABLED", "DELETED"].includes(status)) throw new MockError(400, "账号状态无效");
    const inRange = dateFilter(query);
    return paginate(state.accounts.map(({ user }) => user).filter((user) =>
      user.username.toLowerCase().includes(username) && user.displayName.toLowerCase().includes(displayName) &&
      (!status || status === user.status) && inRange(user.createdAt))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
      .map((user) => describeUser(state, user, actor.id)), query);
  }],
  ["GET", /^\/management\/platform\/users\/(\d+)$/, (context) => {
    const actor = requirePlatformAdmin(context);
    return describeUser(context.state, accountById(context.state, positiveInt(context.params[1])).user, actor.id);
  }],
  ["PATCH", /^\/management\/platform\/users\/(\d+)$/, (context) => {
    const actor = requirePlatformAdmin(context);
    const { state, params } = context;
    const { user } = accountById(state, positiveInt(params[1]));
    const { action, reason: raw } = fields<ChangeUserStatusInput>(context, "action", "reason");
    if (!["DISABLE", "ENABLE", "DELETE"].includes(action)) throw new MockError(400, "账号操作无效");
    const reason = requiredText(raw, 255, "处理原因");
    const permission = describeUser(state, user, actor.id).actions[action];
    if (!permission?.allowed) throw new MockError(409, permission?.reason ?? "当前状态不可操作");
    user.status = { DISABLE: "DISABLED", ENABLE: "ACTIVE", DELETE: "DELETED" }[action] as User["status"];
    if (user.status !== "ACTIVE") {
      for (const [token, session] of Object.entries(state.sessions)) if (session.userId === user.id) delete state.sessions[token];
    }
    recordAction(state, "platform", actor, { DISABLE: "禁用账号", ENABLE: "解禁账号", DELETE: "删除账号" }[action], user.username, reason);
    return describeUser(state, user, actor.id);
  }],
  ["GET", /^\/management\/platform\/communities$/, (context) => {
    requirePlatformAdmin(context);
    const { state, query } = context;
    const keyword = inputText(query.get("keyword") ?? "", 80, "社区名称或标识").toLowerCase();
    const status = query.get("status");
    if (status && !["NORMAL", "FROZEN", "ARCHIVED"].includes(status)) throw new MockError(400, "社区状态无效");
    return paginate(state.communities.filter((row) => (!status || status === row.status) &&
      (row.name.toLowerCase().includes(keyword) || row.slug.toLowerCase().includes(keyword)))
      .map((row) => summarizeCommunity(state, row)), query);
  }],
  ["GET", /^\/management\/platform\/communities\/(\d+)$/, (context) => {
    requirePlatformAdmin(context);
    return describeCommunity(context.state, positiveInt(context.params[1]));
  }],
  ["POST", /^\/management\/platform\/communities$/, (context) => {
    const actor = requirePlatformAdmin(context);
    const { state } = context;
    const data = fields<CreateCommunityInput>(context, "name", "description", "joinApprovalRequired", "memberPostingOnly", "slug");
    const { slug, ...input } = data;
    const name = requiredText(input.name, 40, "社区名称");
    const description = inputText(input.description, 255, "社区简介");
    if (typeof input.joinApprovalRequired !== "boolean" || typeof input.memberPostingOnly !== "boolean") {
      throw new MockError(400, "开关值无效");
    }
    if (typeof slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 40) {
      throw new MockError(400, "标识需要为 1–40 位小写字母、数字或连字符");
    }
    checkCommunityName(state, name);
    if (state.communities.some((row) => row.slug === slug)) throw new MockError(409, "社区标识已存在");
    const id = state.nextId++;
    state.communities.push({
      ...input, id, name, description, slug, ownerId: actor.id, status: "NORMAL", createdAt: new Date().toISOString(),
      memberCount: 0, postCount: 0, sections: [],
    });
    const defaults = makeDefaultMockChannels(id, () => state.nextId++);
    (state.channelGroups ??= []).push(...defaults.groups);
    (state.channels ??= []).push(...defaults.channels);
    state.viewers[viewerKey(id, actor.id)] = { membership: { id: state.nextId++, role: "ADMIN", status: "APPROVED" }, joinRequest: null };
    recordAction(state, "platform", actor, "创建社区", name);
    return describeCommunity(state, id);
  }],
  ["PATCH", /^\/management\/platform\/communities\/(\d+)\/status$/, (context) => {
    const actor = requirePlatformAdmin(context);
    const { state, params } = context;
    const community = accessibleCommunity(state, positiveInt(params[1]));
    const { status, reason: raw } = fields<PlatformCommunityStatusInput>(context, "status", "reason");
    const reason = requiredText(raw, 255, "处理原因");
    if (status !== "NORMAL" && status !== "FROZEN") throw new MockError(400, "社区状态无效");
    if (community.status === "ARCHIVED" || community.status === status) throw new MockError(409, "当前状态不可变更");
    community.status = status;
    recordAction(state, "platform", actor, status === "FROZEN" ? "停用社区" : "启用社区", community.name, reason);
    return describeCommunity(state, community.id);
  }],
  ["POST", /^\/management\/platform\/communities\/(\d+)\/administrators$/, (context) => {
    const actor = requirePlatformAdmin(context);
    const { state, params } = context;
    const community = accessibleCommunity(state, positiveInt(params[1]));
    const { username: rawName, action, reason: raw } = fields<AppointCommunityAdminInput>(context, "username", "action", "reason");
    const username = requiredText(rawName, 32, "用户名");
    const reason = requiredText(raw, 255, "处理原因");
    if (action !== "APPOINT" && action !== "REVOKE") throw new MockError(400, "任命操作无效");
    if (community.status !== "NORMAL") throw new MockError(409, "社区停用期间不能调整管理员");
    const account = state.accounts.find(({ user }) => user.username === username);
    if (!account) throw new MockError(404, "账号不存在");
    const { user } = account;
    if (user.id === community.ownerId) throw new MockError(409, "社区所有者不能在此调整");
    const key = viewerKey(community.id, user.id);
    const current = state.viewers[key];
    if (action === "APPOINT") {
      if (user.status !== "ACTIVE") throw new MockError(409, "只能任命有效账号");
      if (current?.membership?.role === "ADMIN" && current.membership.status === "APPROVED") throw new MockError(409, "此账号已是社区管理员");
      state.viewers[key] = {
        membership: { id: current?.membership?.id ?? state.nextId++, role: "ADMIN", status: "APPROVED" },
        joinRequest: current?.joinRequest?.status === "PENDING" ? {
          ...current.joinRequest, status: "APPROVED", resolution: { reason, reviewedAt: new Date().toISOString() },
        } : current?.joinRequest ?? null,
      };
    } else {
      if (current?.membership?.role !== "ADMIN" || current.membership.status !== "APPROVED") throw new MockError(409, "该账号不是此社区管理员");
      current.membership.role = "MEMBER";
    }
    recordAction(state, "platform", actor, action === "APPOINT" ? "任命社区管理员" : "撤销社区管理员", `${community.name} / ${username}`, reason);
    return describeCommunity(state, community.id);
  }],
];
