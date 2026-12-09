import type {
  CustomField, CustomFieldInput, EditableProfileFields, FieldValue, Leaderboard, LeaderboardInput, LeaderboardResult, ProfileCardConfig, PublicProfileCard,
} from "@perfectly/contracts";
import { request } from "./request";

export const customizationAvailable = __MOCK_MODE__;

function customRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!customizationAvailable) return Promise.reject(new Error("自定义字段服务尚未接入"));
  return request<T>({ ...options, auth: true });
}

export const customizationApi = {
  management: (id: number, signal?: AbortSignal) =>
    customRequest<{ fields: CustomField[]; fieldIds: number[]; boards: Leaderboard[] }>({ path: `/communities/${id}/customization`, signal }),
  createField: (id: number, data: CustomFieldInput) =>
    customRequest<CustomField>({ path: `/communities/${id}/custom-fields`, method: "POST", data }),
  updateField: (id: number, fieldId: number, data: Partial<CustomFieldInput> & { active?: boolean }) =>
    customRequest<CustomField>({ path: `/communities/${id}/custom-fields/${fieldId}`, method: "PATCH", data }),
  fields: (id: number, userId: number, signal?: AbortSignal) =>
    customRequest<EditableProfileFields>({ path: `/communities/${id}/custom-fields/values/${userId}`, signal }),
  saveValues: (id: number, userId: number, values: Array<{ fieldId: number; value: FieldValue }>) =>
    customRequest<EditableProfileFields>({ path: `/communities/${id}/custom-fields/values/${userId}`, method: "PUT", data: { values } }),
  profileCard: (id: number, userId: number, signal?: AbortSignal) =>
    customRequest<PublicProfileCard>({ path: `/communities/${id}/profile-card/${userId}`, signal }),
  saveProfileCard: (id: number, fieldIds: number[]) =>
    customRequest<ProfileCardConfig>({ path: `/communities/${id}/profile-card`, method: "PUT", data: { fieldIds } }),
  leaderboards: (id: number, signal?: AbortSignal) =>
    customRequest<LeaderboardResult[]>({ path: `/communities/${id}/leaderboards`, signal }),
  createLeaderboard: (id: number, data: LeaderboardInput) =>
    customRequest<Leaderboard>({ path: `/communities/${id}/leaderboards`, method: "POST", data }),
  updateLeaderboard: (id: number, boardId: number, data: Partial<LeaderboardInput> & { active?: boolean }) =>
    customRequest<Leaderboard>({ path: `/communities/${id}/leaderboards/${boardId}`, method: "PATCH", data }),
  deleteLeaderboard: (id: number, boardId: number) =>
    customRequest<null>({ path: `/communities/${id}/leaderboards/${boardId}`, method: "DELETE" }),
};
