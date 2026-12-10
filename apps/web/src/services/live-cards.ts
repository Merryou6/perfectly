import type { BackendCommunityPageSchema, CommunityPageSchema, CommunityPageVersionDetail, PageVersionSummary } from "@perfectly/contracts";
import { request } from "./request";

type CardDiff = { added: string[]; removed: string[]; changed: string[]; orderChanged: boolean; themeChanged?: boolean; layoutChanged?: boolean };
export interface LiveCardDraft {
  pageId?: number;
  versionId: number | null;
  status: "DRAFT" | "UNSUPPORTED";
  schema?: BackendCommunityPageSchema;
  changeSummary: string;
  model?: { provider: string; modelName: string };
  unsupported: string[];
  diff?: CardDiff;
}

const pageRoot = (id: number) => `/community-pages/${id}`;
export const liveCardsApi = {
  generate(communityId: number, pageKey: string, prompt: string, signal: AbortSignal, baseVersionId?: number) {
    return request<LiveCardDraft>({
      path: `/communities/${communityId}/pages/${encodeURIComponent(pageKey)}/drafts`,
      auth: true, method: "POST", data: { prompt, baseVersionId }, signal,
    });
  },
  discard(pageId: number, versionId: number, signal: AbortSignal) {
    return request<null>({ path: `${pageRoot(pageId)}/drafts/${versionId}`, auth: true, method: "DELETE", signal });
  },
  publish(pageId: number, versionId: number, signal: AbortSignal) {
    return request<unknown>({ path: `${pageRoot(pageId)}/publish`, auth: true, method: "POST", data: { versionId }, signal });
  },
  async version(pageId: number, version: PageVersionSummary): Promise<CommunityPageVersionDetail> {
    const { schema, previous } = await request<{ schema: BackendCommunityPageSchema; previous: { versionNo: number; schema: BackendCommunityPageSchema } | null }>({
      path: `${pageRoot(pageId)}/versions/${version.id}`, auth: true,
    });
    return { version, schema: comparisonSchema(schema),
      previous: previous ? { versionNo: previous.versionNo, schema: comparisonSchema(previous.schema) } : null };
  },
};

function comparisonSchema(schema: BackendCommunityPageSchema): CommunityPageSchema {
  // Preserve wire-only fields for version history and its JSON snapshot.
  return schema as unknown as CommunityPageSchema;
}

export interface LiveBindingResources {
  fields: Array<{ id: number; name: string }>;
  leaderboards: Array<{ id: number; name: string; public: boolean }>;
  sections: Array<{ id: number; name: string }>;
}
export type LiveDataRows = { items: Array<Record<string, unknown>>; page: number; hidden: boolean };
const editorRoot = (id: number, key: string) => `/communities/${id}/pages/${encodeURIComponent(key)}`;
export const liveCardEditor = {
  resources: (id: number, key: string) => request<LiveBindingResources>({ path: editorRoot(id, key) + "/resources", auth: true }),
  preview: (id: number, key: string, schema: BackendCommunityPageSchema, signal?: AbortSignal) => request<Array<{ cardId: string; data: LiveDataRows }>>({
    path: editorRoot(id, key) + "/preview-data", method: "POST", auth: true, data: { schema }, signal,
  }),
};

export type LiveActionSuggestion = {
  status: "DRAFT" | "UNSUPPORTED";
  action?: import("@perfectly/contracts").CommunityCardAction;
  actionParams?: import("@perfectly/contracts").BackendCommunityCard["actionParams"];
  summary: string;
  unsupported: string[];
  scope?: string;
  model?: { provider: string; modelName: string };
};
export function suggestLiveCardAction(
  id: number, key: string, card: import("@perfectly/contracts").BackendCommunityCard, prompt: string, signal: AbortSignal,
) {
  return request<LiveActionSuggestion>({
    path: editorRoot(id, key) + "/action-suggestion", method: "POST", auth: true, data: { card, prompt }, signal,
  });
}
