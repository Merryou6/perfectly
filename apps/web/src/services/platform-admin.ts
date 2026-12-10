import type {
  AppointCommunityAdminInput, ChangeUserStatusInput, CommunitySummary, CreateCommunityInput,
  ManagementRecord, PageResult, PaginationQuery, PlatformCommunityDetail, PlatformCommunityQuery,
  PlatformCommunityStatusInput, PlatformUserDetail, PlatformUserQuery, Tag, User,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { managedDetail, managementRequest } from "./management";
import { useAuthStore } from "../store/auth";

const root = "/management/platform";

function userActions(user: User): PlatformUserDetail {
  const self = useAuthStore.getState().user?.id === user.id;
  const common = self ? "不能修改当前管理员的账号" : user.status === "DELETED" ? "已注销的账号不可修改" : null;
  return {
    ...user,
    actions: {
      DISABLE: { allowed: !common && user.status === "ACTIVE", reason: common ?? "仅正常账号可禁用" },
      ENABLE: { allowed: !common && user.status === "DISABLED", reason: common ?? "仅已禁用的账号可解禁" },
      DELETE: { allowed: !common, reason: common ?? undefined },
    },
  };
}

async function readCommunity(id: number, signal?: AbortSignal): Promise<PlatformCommunityDetail> {
  if (__MOCK_MODE__) return managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}`, { signal });
  const { sections: _, administrators, ...community } = await managedDetail(id, signal);
  return { community, administrators };
}
export const platformAdminApi = {
  tags: (query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<Tag>>(`/admin/tags${queryString(query)}`, { signal }),
  saveTag: (id: number | undefined, data: Pick<Tag, "name" | "active">) =>
    managementRequest<Tag>(id === undefined ? "/admin/tags" : `/admin/tags/${id}`, { method: id === undefined ? "POST" : "PATCH", data }),
  users: async ({ dateFrom, dateTo, ...query }: PlatformUserQuery, signal: AbortSignal) => {
    if (__MOCK_MODE__) return managementRequest<PageResult<PlatformUserDetail>>(`${root}/users${queryString({ ...query, dateFrom, dateTo })}`, { signal });
    const result = await managementRequest<PageResult<User>>(`/admin/users${queryString({ ...query, from: dateFrom, to: dateTo })}`, { signal });
    return { ...result, items: result.items.map(userActions) };
  },
  user: async (id: number, signal: AbortSignal) => __MOCK_MODE__
    ? managementRequest<PlatformUserDetail>(`${root}/users/${id}`, { signal })
    : userActions(await managementRequest<User>(`/admin/users/${id}`, { signal })),
  userStatus: async (id: number, data: ChangeUserStatusInput) => {
    if (__MOCK_MODE__) return managementRequest<PlatformUserDetail>(`${root}/users/${id}`, { method: "PATCH", data });
    const status = { DISABLE: "DISABLED", ENABLE: "ACTIVE", DELETE: "DELETED" }[data.action];
    return userActions(await managementRequest<User>(`/admin/users/${id}/status`, { method: "PATCH", data: { status, reason: data.reason } }));
  },
  communities: (query: PlatformCommunityQuery, signal: AbortSignal) =>
    managementRequest<PageResult<CommunitySummary>>(`${__MOCK_MODE__ ? `${root}/communities` : "/management/communities"}${queryString(query)}`, { signal }),
  community: readCommunity,
  createCommunity: async (data: CreateCommunityInput) => {
    if (__MOCK_MODE__) return managementRequest<PlatformCommunityDetail>(`${root}/communities`, { method: "POST", data });
    const created = await managementRequest<{ id: number }>("/communities", { method: "POST", data });
    return readCommunity(created.id);
  },
  communityStatus: async (id: number, data: PlatformCommunityStatusInput) => {
    if (__MOCK_MODE__) return managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}/status`, { method: "PATCH", data });
    await managementRequest(`/communities/${id}`, { method: "PATCH", data });
    return readCommunity(id);
  },
  appointment: async (id: number, data: AppointCommunityAdminInput) => {
    if (__MOCK_MODE__) return managementRequest<PlatformCommunityDetail>(`${root}/communities/${id}/administrators`, { method: "POST", data });
    const username = data.username.trim();
    const candidates = await managementRequest<PageResult<User>>(`/admin/users${queryString({ username, pageSize: 100 })}`);
    const member = candidates.items.find((item) => item.username.toLowerCase() === username.toLowerCase());
    if (!member || member.status !== "ACTIVE") throw new Error("未找到该用户名的正常账号");
    await managementRequest(`/communities/${id}/members/${member.id}`, {
      method: "PATCH", data: { role: data.action === "APPOINT" ? "ADMIN" : "MEMBER",
        ...(data.action === "APPOINT" ? { status: "APPROVED" } : {}), reason: data.reason },
    });
    return readCommunity(id);
  },
  records: (query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ManagementRecord>>(`${root}/records${queryString(query)}`, { signal }),
};
