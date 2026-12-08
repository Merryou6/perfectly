import type { CommunityPageSchema, UserSummary } from "./index";

export type CardSource = "community" | "posts" | "members" | "custom-field" | "leaderboard";
export type CardValue = string | number | boolean | null;

export interface CardBinding {
  source: CardSource;
  resourceId?: number;
  titleField: string;
  detailField?: string;
  sortBy?: string;
  direction?: "asc" | "desc";
  filter?: string;
  pageSize: number;
  visibility?: "always" | "with-data";
  audience?: "public" | "members";
}

export type CardInteraction = "browse-posts" | "post-detail" | "refresh" | "filter" | "join-community";

export interface CardIssue {
  path: string;
  message: string;
}

export interface CardResources {
  fields: Array<{ id: number; name: string }>;
  leaderboards: Array<{ id: number; name: string }>;
}

export interface CardDataQuery {
  page: number;
  filter?: string;
}

export interface CardDataRow {
  id: number;
  title: CardValue;
  detail: CardValue;
}
export interface GenerateCardDraftInput {
  prompt: string;
  baseVersionId?: number;
  basePublishedVersionId: number | null;
  baseSchema?: CommunityPageSchema;
}

export interface CardSchemaChange {
  path: string;
  kind: "added" | "removed" | "changed";
  label: string;
  before?: string;
  after?: string;
}

export interface CardGenerationAudit {
  id: number;
  baseVersionId: number | null;
  basePublishedVersionId: number | null;
  prompt: string;
  summary: string;
  changes: CardSchemaChange[];
  model: { provider: string; name: string; version: string };
  createdBy: Pick<UserSummary, "id" | "displayName">;
  createdAt: string;
}

export interface GeneratedCardDraft {
  status: "DRAFT";
  pageKey: string;
  schema: CommunityPageSchema;
  audit: CardGenerationAudit;
}
