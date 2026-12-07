import type {
  CommunityModerationPolicy, ModerationAuditEntry, ModerationItem, ModerationItemDetail, ModerationQuery, ModerationTargetType,
  FileSummary, PageResult, PaginationQuery, ReviewContentInput, SensitiveWord, SensitiveWordInput,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { communityAdminPath, managementRequest } from "./management";

const root = "/management/moderation";
const wordPath = (scope: number | "platform") => `/management/sensitive-words/${scope}`;
export const moderationTargetPath = (type: ModerationTargetType, id: number) =>
  `${root}/${type === "POST" ? "posts" : "comments"}/${id}`;

export const moderationApi = {
  file: (target: { type: ModerationTargetType; id: number }, fileId: number, signal: AbortSignal) =>
    managementRequest<FileSummary>(`${moderationTargetPath(target.type, target.id)}/files/${fileId}`, { signal }),
  content: (target: { type: ModerationTargetType; id: number }, fileId: number, variant: "original" | "poster", signal: AbortSignal) =>
    managementRequest<Blob>(`${moderationTargetPath(target.type, target.id)}/files/${fileId}/content?variant=${variant}`, { signal }),
  list: (query: ModerationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ModerationItem>>(`${root}${queryString(query)}`, { signal }),
  detail: (type: ModerationTargetType, id: number, signal: AbortSignal) =>
    managementRequest<ModerationItemDetail>(moderationTargetPath(type, id), { signal }),
  review: (type: ModerationTargetType, id: number, data: ReviewContentInput) =>
    managementRequest<ModerationItemDetail>(`${moderationTargetPath(type, id)}/review`, { method: "POST", data }),
  policy: (id: number, signal: AbortSignal) =>
    managementRequest<CommunityModerationPolicy>(`${communityAdminPath(id)}/moderation-policy`, { signal }),
  savePolicy: (id: number, data: CommunityModerationPolicy) =>
    managementRequest<CommunityModerationPolicy>(`${communityAdminPath(id)}/moderation-policy`, { method: "PUT", data }),
  words: (scope: number | "platform", query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<SensitiveWord>>(`${wordPath(scope)}${queryString(query)}`, { signal }),
  saveWord: (scope: number | "platform", id: number | undefined, data: SensitiveWordInput) =>
    managementRequest<SensitiveWord>(id === undefined ? wordPath(scope) : `${wordPath(scope)}/${id}`, { method: id === undefined ? "POST" : "PUT", data }),
  deleteWord: (scope: number | "platform", id: number) =>
    managementRequest<null>(`${wordPath(scope)}/${id}`, { method: "DELETE" }),
  rejections: (id: number, query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ModerationAuditEntry>>(`${communityAdminPath(id)}/rejected-submissions${queryString(query)}`, { signal }),
};
