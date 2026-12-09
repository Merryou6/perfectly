import type {
  CardBinding, CardDataQuery, CardDataRow, CardIssue, CardResources, CommunityPageSchema, PageResult,
} from "@perfectly/contracts";
import { request } from "./request";

const pathFor = (communityId: number, pageKey: string) =>
  `/communities/${communityId}/pages/${encodeURIComponent(pageKey)}`;

export const cardDataApi = {
  resources: (communityId: number, pageKey: string) =>
    request<CardResources>({ path: `${pathFor(communityId, pageKey)}/resources`, auth: true }),
  validate: (communityId: number, pageKey: string, schema: CommunityPageSchema, signal?: AbortSignal) =>
    request<CardIssue[]>({ path: `${pathFor(communityId, pageKey)}/validate`, method: "POST", data: { schema }, auth: true, signal }),
  preview: (communityId: number, pageKey: string, binding: CardBinding, query: CardDataQuery, signal: AbortSignal) =>
    request<PageResult<CardDataRow>>({
      path: `${pathFor(communityId, pageKey)}/preview-data`, method: "POST", data: { binding, ...query }, auth: true, signal,
    }),
  published(communityId: number, pageKey: string, versionNo: number, cardId: string, query: CardDataQuery, signal: AbortSignal) {
    const params = new URLSearchParams({ versionNo: String(versionNo), page: String(query.page) });
    if (query.filter) params.set("filter", query.filter);
    return request<PageResult<CardDataRow>>({
      path: `${pathFor(communityId, pageKey)}/card-data/${encodeURIComponent(cardId)}?${params}`, auth: true, signal,
    });
  },
};
