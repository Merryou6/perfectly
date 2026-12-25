import type { UserSummary } from "./index";

export type CustomFieldType = "TEXT" | "NUMBER" | "BOOLEAN" | "DATE";
export type CustomFieldVisibility = "PUBLIC" | "MEMBERS" | "PRIVATE";
export type FieldValue = string | number | boolean | null;

export interface FieldEditPermissions {
  self: boolean;
  admin: boolean;
  hook: boolean;
}

export interface FieldLimits {
  min?: number;
  max?: number;
  maxLength?: number;
  earliest?: string;
  latest?: string;
}

export interface CustomFieldInput {
  key: string;
  name: string;
  type: CustomFieldType;
  defaultValue: FieldValue;
  description: string;
  visibility: CustomFieldVisibility;
  editPermissions: FieldEditPermissions;
  required: boolean;
  limits: FieldLimits;
}

export interface CustomField extends CustomFieldInput {
  id: number;
  communityId: number;
  active: boolean;
  createdAt?: string;
}

export interface CustomFieldValue {
  fieldId: number;
  userId: number;
  value: FieldValue;
  updatedAt: string;
}

export interface PublicProfileCard {
  user: UserSummary;
  fields: Array<{ id: number; name: string; value: FieldValue }>;
}

export interface EditableProfileFields {
  user: UserSummary;
  items: Array<{ field: CustomField; value: FieldValue; canEdit: boolean }>;
}

export interface LeaderboardInput {
  name: string;
  description: string;
  fieldId: number;
  public?: boolean;
  period: "ALL_TIME" | "MONTH" | "WEEK";
  sort: "ASC" | "DESC";
  limit: number;
}

export interface Leaderboard extends LeaderboardInput {
  id: number;
  communityId: number;
  active: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  user: UserSummary;
  value: number;
}

export interface LeaderboardResult {
  leaderboard: Leaderboard;
  calculatedAt: string;
  entries: LeaderboardEntry[];
}
