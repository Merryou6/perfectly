import { notify } from "./notification-events";
import {
  type CommunityAdminDetail, type CommunityAdminMember, type CommunitySettingsInput,
  type ManagedJoinRequest, type ManageMemberInput, type ManagedTag, type MergeTagInput,
  type ReorderSectionsInput, type ReviewJoinInput, type SaveSectionInput, type SaveTagInput, type SectionPostingRules,
  type SectionSummary,
} from "@perfectly/contracts";
import { configurablePostTypes } from "../utils/post-types";
import {
  bool, fields, recordAction, requireCommunityAdmin, requiredText, summarizeCommunity, userSummary,
} from "./admin-support";
import { tagsIn, viewerKey, type MockState } from "./fixtures";
import { body, canManage, inputText, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";

export function effectiveRules(state: MockState, section: SectionSummary) {
  const scheduled = state.scheduledRules?.[section.id];
  const rules = scheduled && Date.parse(scheduled.effectiveAt) <= Date.now() ? scheduled.rules : section.postingRules;
  return rules && { ...rules, requiresTitle: true, requiresBody: false, requiredFields: ["title"] };
}

const byOrder = (left: SectionSummary, right: SectionSummary) => left.sortOrder - right.sortOrder || left.id - right.id;

function adminDetail(state: MockState, community: MockState["communities"][number]): CommunityAdminDetail {
  const sections = [
    ...community.sections.map((section) => ({ ...section, status: "NORMAL" as const })),
    ...(state.archivedSections ?? []).filter((section) => section.communityId === community.id)
      .map((section) => ({ ...section, status: "ARCHIVED" as const })),
  ].sort(byOrder).map((section) => ({
    ...section, postingRules: effectiveRules(state, section),
    scheduledRules: state.scheduledRules?.[section.id] ?? null,
  }));
  const tags: ManagedTag[] = tagsIn(state, community.id).map((tag) => ({
    ...tag,
    usageCount: state.posts.filter((post) => post.community.id === community.id && post.status !== "DELETED" &&
      post.tags?.some(({ id }) => id === tag.id)).length,
  }));
  return { ...summarizeCommunity(state, community), sections, tags };
}

export function settingsInput(context: MockContext): CommunitySettingsInput {
  const data = fields<CommunitySettingsInput>(context, "name", "description", "joinApprovalRequired", "memberPostingOnly");
  return {
    name: requiredText(data.name, 40, "社区名称"), description: inputText(data.description, 255, "社区简介"),
    joinApprovalRequired: bool(data.joinApprovalRequired), memberPostingOnly: bool(data.memberPostingOnly),
  };
}

export function checkCommunityName(state: MockState, name: string, id?: number) {
  if (state.communities.some((row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase())) {
    throw new MockError(409, "社区名称已存在");
  }
}

function readSectionInput(context: MockContext) {
  const keys: (keyof SaveSectionInput)[] = ["name", "description", "status", "rules", "effectiveAt"];
  if (body<SaveSectionInput>(context.request)?.sortOrder !== undefined) keys.push("sortOrder");
  const data = fields<SaveSectionInput>(context, ...keys);
  const { sortOrder, status, effectiveAt } = data;
  if (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0)) throw new MockError(400, "排序须为非负整数");
  if (status !== "NORMAL" && status !== "ARCHIVED") throw new MockError(400, "分区状态无效");
  if (effectiveAt !== null && (typeof effectiveAt !== "string" || !/Z$/.test(effectiveAt) || !Number.isFinite(Date.parse(effectiveAt)))) {
    throw new MockError(400, "请提供 UTC 生效时间");
  }
  const rules = data.rules;
  const { guidelines, allowedTypes, requiredFields = [] } = rules ?? {};
  if (!rules || Array.isArray(rules) ||
      Object.keys(rules).some((key) => !["guidelines", "requiresTitle", "requiresBody", "reviewRequired", "allowedTypes", "requiredFields"].includes(key)) ||
      !Array.isArray(requiredFields) || requiredFields.some((field) => !["title", "body", "attachments", "tags"].includes(field)) ||
      (rules.requiresTitle !== undefined && typeof rules.requiresTitle !== "boolean") ||
      (rules.requiresBody !== undefined && typeof rules.requiresBody !== "boolean") ||
      !Array.isArray(guidelines) || guidelines.length > 12 ||
      !Array.isArray(allowedTypes) || !allowedTypes.length || allowedTypes.some((type) => !configurablePostTypes.includes(type))) {
    throw new MockError(400, "发帖类型或规则格式无效");
  }
  return {
    name: requiredText(data.name, 32, "分区名称"), description: inputText(data.description, 255, "分区说明"),
    sortOrder, status, effectiveAt,
    rules: {
      guidelines: [...new Set(guidelines.map((line) => requiredText(line, 120, "发帖说明")))],
      allowedTypes: [...new Set(allowedTypes)],
      reviewRequired: bool(rules.reviewRequired),
    } satisfies SectionPostingRules,
  };
}

function saveSection(context: MockContext) {
  const { state, params } = context;
  const { user, community } = requireCommunityAdmin(context);
  const data = readSectionInput(context);
  const id = params[2] ? positiveInt(params[2]) : undefined;
  const archived = state.archivedSections ?? [];
  const all = [...community.sections, ...archived.filter(({ communityId }) => communityId === community.id)];
  const previous = all.find((row) => row.id === id);
  if (id !== undefined && !previous) throw new MockError(404, "分区不属于当前社区");
  if (all.some((row) => row.id !== id && row.name.toLowerCase() === data.name.toLowerCase())) throw new MockError(409, "分区名称已存在");
  const scheduled = data.effectiveAt !== null && Date.parse(data.effectiveAt) > Date.now();
  const next: SectionSummary = {
    id: id ?? state.nextId++, communityId: community.id, name: data.name,
    sortOrder: data.sortOrder ?? previous?.sortOrder ?? all.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1,
    description: data.description, postingRules: scheduled ? previous && effectiveRules(state, previous) : data.rules,
  };
  const schedule = state.scheduledRules ??= {};
  if (scheduled) schedule[next.id] = { effectiveAt: data.effectiveAt!, rules: data.rules };
  else delete schedule[next.id];
  community.sections = community.sections.filter((row) => row.id !== next.id);
  state.archivedSections = archived.filter((row) => row.id !== next.id);
  if (data.status === "NORMAL") community.sections.push(next);
  else state.archivedSections.push(next);
  recordAction(state, community.id, user, data.status === "ARCHIVED" ? "归档分区" : id ? "保存分区" : "创建分区", next.name);
  return adminDetail(state, community);
}

function reorderSections(context: MockContext) {
  const { state } = context;
  const { user, community } = requireCommunityAdmin(context);
  const { sectionIds } = fields<ReorderSectionsInput>(context, "sectionIds");
  if (!Array.isArray(sectionIds) || !sectionIds.length || sectionIds.some(id => !Number.isInteger(id) || id < 1) ||
      new Set(sectionIds).size !== sectionIds.length) throw new MockError(400, "分区顺序无效");

  const sections = [...community.sections, ...(state.archivedSections ?? []).filter(section => section.communityId === community.id)];
  const byId = new Map(sections.map(section => [section.id, section]));
  if (sectionIds.length !== sections.length || sectionIds.some(id => !byId.has(id))) {
    throw new MockError(409, "分区列表已变化，请刷新后重新排序");
  }
  const ordered = sectionIds.map(id => byId.get(id)!);
  if (ordered.some((section, index) => section.sortOrder !== index)) {
    ordered.forEach((section, index) => { section.sortOrder = index; });
    recordAction(state, community.id, user, "调整分区顺序", ordered.map(({ name }) => name).join("、"));
  }
  return adminDetail(state, community).sections;
}

function requestsFor(state: MockState, communityId: number) {
  return state.accounts.flatMap(({ user }) => {
    const request = state.viewers[viewerKey(communityId, user.id)]?.joinRequest;
    return request ? [{ ...request, user: userSummary(user), reason: request.reason ?? null }] : [];
  }).sort((a, b) => b.id - a.id);
}

function membersFor(state: MockState, communityId: number, ownerId: number): CommunityAdminMember[] {
  return state.accounts.flatMap(({ user }) => {
    const member = state.viewers[viewerKey(communityId, user.id)]?.membership;
    return member ? [{
      user: userSummary(user), status: member.status, role: member.role, postingRestricted: Boolean(member.postingRestricted),
      manageable: member.status === "APPROVED" && member.role !== "ADMIN" && user.id !== ownerId,
    }] : [];
  });
}

function saveTag(context: MockContext) {
  const { state, params } = context;
  const { user, community } = requireCommunityAdmin(context);
  const data = fields<SaveTagInput>(context, "name", "status");
  const name = requiredText(data.name, 24, "标签名称");
  if (data.status !== "ACTIVE" && data.status !== "DISABLED") throw new MockError(400, "标签状态无效");
  const tags = tagsIn(state, community.id);
  const id = params[2] ? positiveInt(params[2]) : undefined;
  const tag = tags.find((row) => row.id === id);
  if (id !== undefined && !tag) throw new MockError(404, "标签不属于当前社区");
  if (tag?.mergedIntoId) throw new MockError(409, "此标签已合并");
  if (tags.some((row) => row.id !== id && row.name.toLowerCase() === name.toLowerCase())) throw new MockError(409, "标签重名，请使用合并操作");
  if (tag) Object.assign(tag, { name, status: data.status });
  else tags.push({ id: state.nextId++, name, status: data.status });
  recordAction(state, community.id, user, id ? "保存标签" : "创建标签", name);
  return adminDetail(state, community);
}

export const communityAdminRoutes: MockRoute[] = [
  ["GET", /^\/management\/communities$/, (context) => {
    const { user } = sessionAccount(context).account;
    return paginate(context.state.communities.filter(({ id }) => canManage(context.state, id, user))
      .map(({ id, name, status }) => ({ id, name, status })), context.query);
  }],
  ["GET", /^\/management\/communities\/(\d+)$/, (context) => adminDetail(context.state, requireCommunityAdmin(context).community)],
  ["PATCH", /^\/management\/communities\/(\d+)$/, (context) => {
    const { state } = context;
    const { user, community } = requireCommunityAdmin(context);
    const data = settingsInput(context);
    checkCommunityName(state, data.name, community.id);
    Object.assign(community, data);
    recordAction(state, community.id, user, "保存社区资料", community.name);
    return adminDetail(state, community);
  }],
  ["GET", /^\/management\/communities\/(\d+)\/join-requests$/, (context) => {
    const { community } = requireCommunityAdmin(context);
    const status = context.query.get("status");
    return paginate(requestsFor(context.state, community.id).filter((request) => !status || request.status === status), context.query);
  }],
  ["POST", /^\/management\/communities\/(\d+)\/join-requests\/(\d+)\/review$/, (context): ManagedJoinRequest => {
    const { state, params } = context;
    const { user, community } = requireCommunityAdmin(context);
    const { decision, reason: input } = fields<ReviewJoinInput>(context, "decision", "reason");
    if (decision !== "APPROVE" && decision !== "REJECT") throw new MockError(400, "审批结论无效");
    const reason = decision === "REJECT" ? requiredText(input, 255, "拒绝原因") : inputText(input, 255, "审批说明");
    const target = requestsFor(state, community.id).find(({ id }) => id === positiveInt(params[2]));
    if (!target) throw new MockError(404, "当前社区没有该申请");
    if (target.status !== "PENDING") throw new MockError(409, "该申请已经处理");
    const current = state.viewers[viewerKey(community.id, target.user.id)];
    if (state.accounts.find(({ user }) => user.id === target.user.id)?.user.status !== "ACTIVE") {
      throw new MockError(409, "该账号当前不可用");
    }
    const status: ManagedJoinRequest["status"] = decision === "APPROVE" ? "APPROVED" : "REJECTED";
    const request = { ...current.joinRequest!, status, resolution: { reason: reason || null, reviewedAt: new Date().toISOString() } };
    Object.assign(current, {
      joinRequest: request,
      membership: { id: current.membership?.id ?? state.nextId++, role: "MEMBER", status },
    });
    recordAction(state, community.id, user, decision === "APPROVE" ? "批准申请" : "拒绝申请", target.user.username, reason || null);
    notify(state, target.user.id, { kind: "JOIN_RESULT", title: "社区申请已处理",
      message: `你加入「${community.name}」的申请${status === "APPROVED" ? "已通过" : "未通过"}。${reason}`,
      target: { type: "COMMUNITY", communityId: community.id } });
    return { ...request, user: target.user, reason: target.reason };
  }],
  ["GET", /^\/management\/communities\/(\d+)\/members$/, (context) => {
    const { community } = requireCommunityAdmin(context);
    const keyword = inputText(context.query.get("keyword") ?? "", 80, "搜索词").toLowerCase();
    return paginate(membersFor(context.state, community.id, community.ownerId).filter(({ user }) =>
      user.username.toLowerCase().includes(keyword) || user.displayName.toLowerCase().includes(keyword)), context.query);
  }],
  ["PATCH", /^\/management\/communities\/(\d+)\/members\/(\d+)$/, (context) => {
    const { state, params } = context;
    const { community, user } = requireCommunityAdmin(context);
    const targetId = positiveInt(params[2]);
    const target = membersFor(state, community.id, community.ownerId).find(({ user }) => user.id === targetId);
    if (!target) throw new MockError(404, "成员不属于当前社区");
    if (!target.manageable) throw new MockError(403, "当前成员关系不可处置");
    const data = fields<ManageMemberInput>(context, "action", "reason");
    if (!["RESTRICT", "ALLOW", "REMOVE"].includes(data.action)) throw new MockError(400, "成员操作无效");
    const reason = requiredText(data.reason, 255, "处理原因");
    const current = state.viewers[viewerKey(community.id, targetId)];
    const member = current.membership!;
    if (data.action === "REMOVE") {
      current.membership = { id: member.id, role: member.role, status: "LEFT", exitReason: "REMOVED" };
      if (current.joinRequest?.status === "PENDING") current.joinRequest.status = "CANCELLED";
    } else member.postingRestricted = data.action === "RESTRICT";
    recordAction(state, community.id, user, { RESTRICT: "限制发帖", ALLOW: "解除发帖限制", REMOVE: "移除成员" }[data.action], target.user.username, reason);
    return membersFor(state, community.id, community.ownerId).find(({ user }) => user.id === targetId);
  }],
  ["POST", /^\/management\/communities\/(\d+)\/sections$/, saveSection],
  ["PUT", /^\/management\/communities\/(\d+)\/sections\/(\d+)$/, saveSection],
  ["PATCH", /^\/communities\/(\d+)\/sections\/order$/, reorderSections],
  ["POST", /^\/management\/communities\/(\d+)\/tags$/, saveTag],
  ["PUT", /^\/management\/communities\/(\d+)\/tags\/(\d+)$/, saveTag],
  ["POST", /^\/management\/communities\/(\d+)\/tags\/(\d+)\/merge$/, (context) => {
    const { state, params } = context;
    const { user, community } = requireCommunityAdmin(context);
    const { targetId } = fields<MergeTagInput>(context, "targetId");
    const tags = tagsIn(state, community.id);
    const source = tags.find(({ id }) => id === positiveInt(params[2]));
    const target = tags.find(({ id }) => id === positiveInt(targetId));
    if (!source || !target) throw new MockError(404, "标签不属于当前社区");
    if (source.id === target.id || source.mergedIntoId || target.status !== "ACTIVE") throw new MockError(409, "请选择另一个启用标签");
    source.status = "DISABLED";
    source.mergedIntoId = target.id;
    for (const post of state.posts) {
      if (post.community.id !== community.id || !post.tags?.some(({ id }) => id === source.id)) continue;
      const migrated = post.tags.map((tag) => tag.id === source.id ? { id: target.id, name: target.name, status: target.status } : tag);
      post.tags = [...new Map(migrated.map((tag) => [tag.id, tag])).values()];
    }
    recordAction(state, community.id, user, "合并标签", `${source.name} → ${target.name}`);
    return adminDetail(state, community);
  }],
  ["GET", /^\/management\/communities\/(\d+)\/records$/, (context) => {
    const { community } = requireCommunityAdmin(context);
    return paginate(context.state.managementRecords?.[community.id] ?? [], context.query);
  }],
];
