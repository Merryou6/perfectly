import type {
  CommunityAdminDetail, CommunityAdminMember, CommunitySettingsInput, ManagedCommunityChoice, ManagedJoinRequest,
  ManageMemberInput, ManageMemberQuery, ManagementRecord, MergeTagInput, PageResult, PaginationQuery, ReviewJoinInput,
  SaveSectionInput, SaveTagInput, StatisticsQuery, StatisticsReport,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const managementAvailable = __MOCK_MODE__;
export const communityManagementPath = "/pages/community-admin/index";
const root = "/management/communities";
export const communityAdminPath = (id: number) => `${root}/${id}`;

export function managementRequest<T>(path: string, options: Omit<Parameters<typeof request<T>>[0], "path" | "auth"> = {}) {
  if (!managementAvailable) return Promise.reject(new Error("管理服务尚未接入"));
  return request<T>({ ...options, path, auth: true });
}

export async function managedCommunities(signal: AbortSignal) {
  const first = await managementRequest<PageResult<ManagedCommunityChoice>>(`${root}?pageSize=100`, { signal });
  const remaining = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.pageSize) - 1) },
    (_, index) => managementRequest<PageResult<ManagedCommunityChoice>>(`${root}?page=${index + 2}&pageSize=100`, { signal }),
  ));
  return [first, ...remaining].flatMap(({ items }) => items);
}

export function readStatistics(query: StatisticsQuery, signal: AbortSignal) {
  return managementRequest<StatisticsReport>(`/admin/statistics${queryString(query)}`, { signal });
}

export const communityAdminApi = {
  detail: (id: number, signal?: AbortSignal) => managementRequest<CommunityAdminDetail>(communityAdminPath(id), { signal }),
  settings: (id: number, data: CommunitySettingsInput) =>
    managementRequest<CommunityAdminDetail>(communityAdminPath(id), { method: "PATCH", data }),
  requests: (id: number, query: PaginationQuery & { status?: string }, signal: AbortSignal) =>
    managementRequest<PageResult<ManagedJoinRequest>>(`${communityAdminPath(id)}/join-requests${queryString(query)}`, { signal }),
  review: (id: number, requestId: number, data: ReviewJoinInput) =>
    managementRequest<ManagedJoinRequest>(`${communityAdminPath(id)}/join-requests/${requestId}/review`, { method: "POST", data }),
  members: (id: number, query: ManageMemberQuery, signal: AbortSignal) =>
    managementRequest<PageResult<CommunityAdminMember>>(`${communityAdminPath(id)}/members${queryString(query)}`, { signal }),
  member: (id: number, userId: number, data: ManageMemberInput) =>
    managementRequest<CommunityAdminMember>(`${communityAdminPath(id)}/members/${userId}`, { method: "PATCH", data }),
  section: (id: number, sectionId: number | null, data: SaveSectionInput) =>
    managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/sections${sectionId === null ? "" : `/${sectionId}`}`,
      { method: sectionId === null ? "POST" : "PUT", data }),
  tag: (id: number, tagId: number | null, data: SaveTagInput) =>
    managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/tags${tagId === null ? "" : `/${tagId}`}`,
      { method: tagId === null ? "POST" : "PUT", data }),
  merge: (id: number, tagId: number, data: MergeTagInput) =>
    managementRequest<CommunityAdminDetail>(`${communityAdminPath(id)}/tags/${tagId}/merge`, { method: "POST", data }),
  records: (id: number, query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ManagementRecord>>(`${communityAdminPath(id)}/records${queryString(query)}`, { signal }),
};
