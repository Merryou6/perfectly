import type {
  AppointCommunityAdminInput, ChangeUserStatusInput, CommunitySummary, CreateCommunityInput,
  ManagementRecord, PageResult, PaginationQuery, PlatformCommunityDetail, PlatformCommunityQuery,
  PlatformCommunityStatusInput, PlatformUserDetail, PlatformUserQuery,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { managementRequest } from "./management";

const root = "/management/platform";

export const platformAdminApi = {
  users: (query: PlatformUserQuery, signal: AbortSignal) =>
    managementRequest<PageResult<PlatformUserDetail>>(`${root}/users${queryString(query)}`, { signal }),
  user: (id: number, signal: AbortSignal) => managementRequest<PlatformUserDetail>(`${root}/users/${id}`, { signal }),
  userStatus: (id: number, data: ChangeUserStatusInput) =>
    managementRequest<PlatformUserDetail>(`${root}/users/${id}`, { method: "PATCH", data }),
  communities: (query: PlatformCommunityQuery, signal: AbortSignal) =>
    managementRequest<PageResult<CommunitySummary>>(`${root}/communities${queryString(query)}`, { signal }),
  community: (id: number, signal: AbortSignal) => managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}`, { signal }),
  createCommunity: (data: CreateCommunityInput) =>
    managementRequest<PlatformCommunityDetail>(`${root}/communities`, { method: "POST", data }),
  communityStatus: (id: number, data: PlatformCommunityStatusInput) =>
    managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}/status`, { method: "PATCH", data }),
  appointment: (id: number, data: AppointCommunityAdminInput) =>
    managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}/administrators`, { method: "POST", data }),
  records: (query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ManagementRecord>>(`${root}/records${queryString(query)}`, { signal }),
};
