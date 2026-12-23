import type {
  CustomField, CustomFieldInput, EditableProfileFields, FieldValue, FieldLimits, CustomFieldType, UserSummary, Leaderboard, LeaderboardInput, LeaderboardResult, ProfileCardConfig, PublicProfileCard,
} from "@perfectly/contracts";
import { request } from "./request";

export const customizationAvailable = true;

function customRequest<T>(options: Parameters<typeof request<T>>[0]) {
  return request<T>({ ...options, auth: true });
}

const mockCustomization = {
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
  leaderboards: (id: number, signal?: AbortSignal, _member?: boolean) =>
    customRequest<LeaderboardResult[]>({ path: `/communities/${id}/leaderboards`, signal }),
  createLeaderboard: (id: number, data: LeaderboardInput) =>
    customRequest<Leaderboard>({ path: `/communities/${id}/leaderboards`, method: "POST", data }),
  updateLeaderboard: (id: number, boardId: number, data: Partial<LeaderboardInput> & { active?: boolean }) =>
    customRequest<Leaderboard>({ path: `/communities/${id}/leaderboards/${boardId}`, method: "PATCH", data }),
  deleteLeaderboard: (id: number, boardId: number) =>
    customRequest<null>({ path: `/communities/${id}/leaderboards/${boardId}`, method: "DELETE" }),
};

type LiveField = Pick<CustomField, "id" | "communityId" | "key" | "name" | "active" | "defaultValue"> & {
  kind: CustomFieldType; public: boolean; memberEditable: boolean; constraints: FieldLimits | null;
};
type LiveProfile = { user: UserSummary; fields: Array<LiveField & { value: FieldValue; canEdit?: boolean }> };
type LiveBoard = Pick<Leaderboard, "id" | "communityId" | "fieldId" | "name" | "active" | "description" | "limit"> & {
  direction: "ASC" | "DESC"; public: boolean;
};
function fieldFromLive(field: LiveField): CustomField {
  return { id: field.id, key: field.key, name: field.name, communityId: field.communityId, type: field.kind,
    defaultValue: field.defaultValue, active: field.active, description: "", required: false, limits: field.constraints ?? {},
    visibility: field.public ? "PUBLIC" : "PRIVATE", editableBy: field.memberEditable ? "USER" : "ADMIN" };
}
function fieldToLive({ type, visibility, editableBy, limits, name, key, defaultValue, active }: Partial<CustomFieldInput> & { active?: boolean }) {
  return { kind: type, public: visibility === undefined ? undefined : visibility === "PUBLIC",
    memberEditable: editableBy === undefined ? undefined : editableBy === "USER", constraints: limits, name, key, defaultValue, active };
}
function boardFromLive({ direction, ...board }: LiveBoard): Leaderboard {
  return { ...board, period: "ALL_TIME", sort: direction };
}
function boardToLive({ sort, fieldId, name, description, limit, active, public: visible }: Partial<LeaderboardInput> & { active?: boolean }) {
  return { direction: sort, fieldId, name, description, limit, active, public: visible };
}
const path = (id: number, suffix: string) => `/communities/${id}/${suffix}`;
function editProfile({ user, fields }: LiveProfile): EditableProfileFields {
  return { user, items: fields.map((field) => ({ field: fieldFromLive(field), value: field.value, canEdit: field.canEdit === true })) };
}
const liveCustomization: typeof mockCustomization = {
  async management(id, signal) {
    const [fields, card, boards] = await Promise.all([
      customRequest<LiveField[]>({ path: path(id, "custom-fields"), signal }),
      request<{ fieldIds: number[] | null }>({ path: path(id, "profile-card"), signal }),
      customRequest<LiveBoard[]>({ path: path(id, "manage/leaderboards"), signal }),
    ]);
    const mapped = fields.map(fieldFromLive);
    return { fields: mapped, fieldIds: card.fieldIds ?? mapped.filter((field) => field.active && field.visibility === "PUBLIC").map((field) => field.id), boards: boards.map(boardFromLive) };
  },
  async createField(id, data) {
    return fieldFromLive(await customRequest<LiveField>({ path: path(id, "custom-fields"), method: "POST", data: fieldToLive(data) }));
  },
  async updateField(id, fieldId, data) {
    return fieldFromLive(await customRequest<LiveField>({ path: path(id, `custom-fields/${fieldId}`), method: "PATCH", data: fieldToLive(data) }));
  },
  async fields(id, userId, signal) {
    return editProfile(await customRequest<LiveProfile>({ path: path(id, `profiles/${userId}/fields`), signal }));
  },
  async saveValues(id, userId, values) {
    return editProfile(await customRequest<LiveProfile>({ path: path(id, `profiles/${userId}/fields`), method: "PUT", data: { values } }));
  },
  async profileCard(id, userId, signal) {
    const { user, fields } = await request<LiveProfile>({ path: path(id, `profiles/${userId}`), signal });
    return { user, fields: fields.map(({ id, name, value }) => ({ id, name, value })) };
  },
  async saveProfileCard(id, fieldIds) {
    const saved = await customRequest<{ fieldIds: number[] }>({ path: path(id, "profile-card"), method: "PUT", data: { fieldIds } });
    return { communityId: id, ...saved };
  },
  async leaderboards(id, signal, member = false) {
    const suffix = member ? "/member" : "";
    const boards = await request<LiveBoard[]>({ path: path(id, `leaderboards${suffix}`), auth: member, signal });
    return Promise.all(boards.map(async ({ id: boardId }) => {
      const { items, calculatedAt, ...board } = await request<LiveBoard & { items: LeaderboardResult["entries"]; calculatedAt: string }>({
        path: path(id, `leaderboards/${boardId}${suffix}`), auth: member, signal,
      });
      return { leaderboard: boardFromLive(board), calculatedAt, entries: items };
    }));
  },
  async createLeaderboard(id, data) {
    return boardFromLive(await customRequest<LiveBoard>({ path: path(id, "leaderboards"), method: "POST", data: boardToLive(data) }));
  },
  async updateLeaderboard(id, boardId, data) {
    return boardFromLive(await customRequest<LiveBoard>({ path: path(id, `leaderboards/${boardId}`), method: "PATCH", data: boardToLive(data) }));
  },
  deleteLeaderboard: mockCustomization.deleteLeaderboard,
};

export const customizationApi = __MOCK_MODE__ ? mockCustomization : liveCustomization;

export function visibleProfileFields(profile: PublicProfileCard) {
  return profile.fields.filter(({ value }) => value !== null && (typeof value !== "string" || value.trim() !== ""));
}

export type LiveThemeInput = { accentColor: string; mode: "LIGHT" | "DARK" | "SYSTEM"; backgroundFileId: string | null };
export type LiveTheme = LiveThemeInput & { backgroundUrl: string | null };
const themeData = ({ accentColor, mode, backgroundFileId }: LiveThemeInput): LiveThemeInput => ({ accentColor, mode, backgroundFileId });
export const themeApi = {
  get: (id: number, signal?: AbortSignal) => request<LiveTheme>({ path: path(id, "theme"), signal }),
  preview: (id: number, data: LiveThemeInput) => customRequest<LiveTheme>({ path: path(id, "theme/preview"), method: "POST", data: themeData(data) }),
  save: (id: number, data: LiveThemeInput) => customRequest<LiveTheme>({ path: path(id, "theme"), method: "PUT", data: themeData(data) }),
  reset: (id: number) => customRequest<LiveTheme>({ path: path(id, "theme"), method: "DELETE" }),
};
