import type {
  CommunityAdminDetail, CommunityAdminMember, CommunitySettingsInput, CommunitySummary, ConfigurablePostType, ManagedSection, PlatformCommunityDetail, SectionPostingRules, ManagedCommunityChoice, ManagedJoinRequest,
  ManageMemberInput, ManageMemberQuery, ManagementRecord, MergeTagInput, PageResult, PaginationQuery, ReviewJoinInput,
  ReorderSectionsInput, SaveSectionInput, SaveTagInput, StatisticsQuery, StatisticsReport,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const managementAvailable = true;
export const communityManagementPath = "/pages/community-admin/index";
const root = "/management/communities";
export const communityAdminPath = (id: number) => `${root}/${id}`;

export function managementRequest<T>(path: string, options: Omit<Parameters<typeof request<T>>[0], "path" | "auth"> = {}) {
  return request<T>({ ...options, path, auth: true });
}

export async function managedCommunities(signal: AbortSignal) {
  const first = await managementRequest<PageResult<ManagedCommunityChoice>>(`${root}?pageSize=100`, { signal });
  const remaining = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.pageSize) - 1) },
    (_, index) => managementRequest<PageResult<ManagedCommunityChoice>>(`${root}?page=${index + 2}&pageSize=100`, { signal }),
  ));
  return [first, ...remaining].flatMap(({ items }) => items);
}

type WireSection = Omit<ManagedSection, "status" | "postingRules"> & {
  status: "NORMAL" | "DISABLED";
  postingRules?: WireRules | null;
};
interface WireRules {
  allowedTypes?: string[];
  requiredFields?: string[];
  guidelines?: string[];
  reviewRequired?: boolean;
  effectiveAt?: string | null;
  previous?: WireRules | null;
}
export type ManagedDetailWire = CommunitySummary & {
  sections: WireSection[];
  administrators: PlatformCommunityDetail["administrators"];
};
type JoinWire = ManagedJoinRequest & { reviewedAt?: string | null; reviewReason?: string | null };
function joinRequest(result: JoinWire): ManagedJoinRequest {
  return { ...result, ...(result.reviewedAt ? { resolution: { reviewedAt: result.reviewedAt, reason: result.reviewReason ?? null } } : {}) };
}
const mockTypes = (types?: string[]) => types?.map((type) => ({ RATING: "SCORE", QNA: "QA" })[type] ?? type) as ConfigurablePostType[] | undefined;
const liveTypes = (types?: ConfigurablePostType[]) => types?.map((type) => ({ SCORE: "RATING", QA: "QNA" } as Record<string, string>)[type] ?? type);
const fromRules = (rules?: WireRules | null): SectionPostingRules | null => !rules ? null : {
  allowedTypes: mockTypes(rules.allowedTypes), guidelines: rules.guidelines ?? [], reviewRequired: rules.reviewRequired,
  requiresTitle: rules.requiredFields?.includes("title"), requiresBody: rules.requiredFields?.includes("body"),
  requiredFields: rules.requiredFields,
};
function fromSection({ postingRules, status, ...section }: WireSection): ManagedSection {
  const scheduled = postingRules?.effectiveAt && Date.parse(postingRules.effectiveAt) > Date.now();
  return {
    ...section, status: status === "NORMAL" ? "NORMAL" : "ARCHIVED",
    postingRules: fromRules(scheduled ? postingRules?.previous : postingRules),
    scheduledRules: scheduled && postingRules?.effectiveAt ? {
      effectiveAt: postingRules.effectiveAt, rules: fromRules(postingRules)!,
    } : null,
  };
}
export function managedDetail(id: number, signal?: AbortSignal) {
  return managementRequest<ManagedDetailWire>(communityAdminPath(id), { signal });
}
async function readCommunity(id: number, signal?: AbortSignal): Promise<CommunityAdminDetail> {
  if (__MOCK_MODE__) return managementRequest<CommunityAdminDetail>(communityAdminPath(id), { signal });
  const { sections, administrators: _, ...detail } = await managedDetail(id, signal);
  return { ...detail, sections: sections.map(fromSection), tags: [] };
}
type LiveStatistics = {
  timezone: "Asia/Shanghai";
  totals: { users: number; newUsers: number; activeUsers: number; posts: number; comments: number };
  trends: { date: string; newUsers: number; activeUsers: number; posts: number; comments: number }[];
  communities: { id: number; name: string; posts: number; comments: number; sections: { id: number; name: string; posts: number; comments: number }[] }[];
};
export async function readStatistics(query: StatisticsQuery, signal: AbortSignal): Promise<StatisticsReport> {
  if (__MOCK_MODE__) return managementRequest<StatisticsReport>(`/admin/statistics${queryString(query)}`, { signal });
  const { communityId, dateFrom, dateTo } = query;
  const data = await managementRequest<LiveStatistics>(`/admin/statistics${queryString({ communityId, from: dateFrom, to: dateTo })}`, { signal });
  const selected = data.communities.find(({ id }) => id === communityId);
  return {
    scope: { communityId: communityId ?? null, name: selected?.name ?? "全平台" },
    dateFrom, dateTo, timezone: data.timezone, granularity: "DAY", calculatedAt: new Date().toISOString(), source: "SERVICE",
    totals: data.totals,
    days: data.trends.map(({ date, ...row }) => ({ date, metrics: { ...row, totalUsers: null } })),
    breakdown: selected?.sections ?? data.communities,
  };
}

export const communityAdminApi = {
  detail: readCommunity,
  settings: async (id: number, data: CommunitySettingsInput) => {
    if (__MOCK_MODE__) return managementRequest<CommunityAdminDetail>(communityAdminPath(id), { method: "PATCH", data });
    await managementRequest(`/communities/${id}`, { method: "PATCH", data });
    return readCommunity(id);
  },
  requests: async (id: number, query: PaginationQuery & { status?: string }, signal: AbortSignal) => {
    const path = __MOCK_MODE__ ? communityAdminPath(id) : `/communities/${id}`;
    const actual = __MOCK_MODE__ ? query : { ...query, status: query.status || "ALL" };
    const result = await managementRequest<PageResult<JoinWire>>(`${path}/join-requests${queryString(actual)}`, { signal });
    return { ...result, items: result.items.map(joinRequest) };
  },
  review: (id: number, requestId: number, data: ReviewJoinInput) =>
    managementRequest<ManagedJoinRequest>(`${__MOCK_MODE__ ? communityAdminPath(id) : `/communities/${id}`}/join-requests/${requestId}/review`, {
      method: "POST", data: __MOCK_MODE__ ? data : { status: data.decision === "APPROVE" ? "APPROVED" : "REJECTED", reason: data.reason },
    }),
  members: (id: number, query: ManageMemberQuery, signal: AbortSignal) =>
    managementRequest<PageResult<CommunityAdminMember>>(`${__MOCK_MODE__ ? communityAdminPath(id) : `/communities/${id}/manage`}/members${queryString(query)}`, { signal }),
  member: (id: number, userId: number, data: ManageMemberInput) =>
    managementRequest<CommunityAdminMember>(`${__MOCK_MODE__ ? communityAdminPath(id) : `/communities/${id}`}/members/${userId}`, {
      method: "PATCH", data: __MOCK_MODE__ ? data : { reason: data.reason,
        ...(data.action === "REMOVE" ? { status: "LEFT" } : { postingRestricted: data.action === "RESTRICT" }) },
    }),
  section: async (id: number, sectionId: number | null, data: Omit<SaveSectionInput, "effectiveAt">) => {
    if (__MOCK_MODE__) return managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/sections${sectionId === null ? "" : `/${sectionId}`}`,
      { method: sectionId === null ? "POST" : "PUT", data: { ...data, effectiveAt: null } });
    const { rules } = data;
    await managementRequest(sectionId === null ? `/communities/${id}/sections` : `/sections/${sectionId}`, {
      method: sectionId === null ? "POST" : "PATCH",
      data: { name: data.name, description: data.description, status: data.status === "ARCHIVED" ? "DISABLED" : "NORMAL", sortOrder: data.sortOrder,
        postingRules: { allowedTypes: liveTypes(rules.allowedTypes), guidelines: rules.guidelines, reviewRequired: rules.reviewRequired } },
    });
    return readCommunity(id);
  },
  reorderSections: async (id: number, data: ReorderSectionsInput) => {
    const path = `/communities/${id}/sections/order`;
    if (__MOCK_MODE__) return managementRequest<ManagedSection[]>(path, { method: "PATCH", data });
    const sections = await managementRequest<WireSection[]>(path, { method: "PATCH", data });
    return sections.map(fromSection);
  },
  tag: (id: number, tagId: number | null, data: SaveTagInput) =>
    managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/tags${tagId === null ? "" : `/${tagId}`}`,
      { method: tagId === null ? "POST" : "PUT", data }),
  merge: (id: number, tagId: number, data: MergeTagInput) =>
    managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/tags/${tagId}/merge`, { method: "POST", data }),
  records: (id: number, query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ManagementRecord>>(`${communityAdminPath(id)}/records${queryString(query)}`, { signal }),
};
