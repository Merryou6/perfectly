import type {
  CommunityModerationPolicy, ContentAttachment, ModerationAuditEntry, ModerationItem, ModerationItemDetail, ModerationPolicyScope,
  ModerationMode, ModerationModelReview, ModerationPreviewInput, ModerationPreviewResult, ModerationQuery, ModerationRule, ModerationTargetType, ModerationVerdict, FileSummary, PageResult, PaginationQuery,
  ReviewContentInput, SensitiveWord, SensitiveWordInput,
} from "@perfectly/contracts";
import { queryString } from "./api";
import { communityAdminPath, managementRequest } from "./management";

const root = "/management/moderation";
const wordPath = (scope: number | "platform") => `/management/sensitive-words/${scope}`;
const liveWordScope = (scope: number | "platform") => queryString({ communityId: scope === "platform" ? 0 : scope });
const liveModerationPath = (type: ModerationTargetType, id: number) => `/moderation/${id}${queryString({ targetType: type })}`;
export const moderationTargetPath = (type: ModerationTargetType, id: number) =>
  `${root}/${type === "POST" ? "posts" : type === "FILE" ? "files" : "comments"}/${id}`;

const verdictForStatus = {
  PENDING: "PENDING", PUBLISHED: "PASS", HIDDEN: "HIDE", DELETED: "DELETE", REJECTED: undefined,
} as const;
const statusForVerdict = { PENDING: "PENDING", PASS: "PUBLISHED", HIDE: "HIDDEN", DELETE: "DELETED" } as const;
interface WireItem {
  id: number;
  targetType: ModerationTargetType;
  targetId: number;
  status: keyof typeof statusForVerdict;
  createdAt: string;
  revision: string;
  snapshot: {
    authorId: number;
    authorName: string;
    authorUsername: string;
    authorAvatarUrl?: string | null;
    communityId: number;
    sectionId: number | null;
    title: string | null;
    body: string | null;
    publishedAt: string;
    attachments: ContentAttachment[];
  };
}
type WireRecord = Omit<ModerationAuditEntry, "verdict" | "modelReviewId" | "matches"> & {
  result: ModerationAuditEntry["verdict"]; aiReviewResultId: number | null;
};
type WireAI = Omit<ModerationModelReview, "risk" | "fallbackReason" | "modelVersion" | "recommendation" | "matchedRules"> & {
  modelVersion?: string | null; riskLevel: ModerationModelReview["risk"]; failureReason: string | null; recommendation: string | null;
  matchedRules?: ModerationModelReview["matchedRules"] | null;
};
interface WirePolicy { aiEnabled: boolean; mode?: ModerationMode; modelRules?: ModerationRule[] | null;
  lowRisk?: "PASS" | "PENDING"; mediumRisk: "PASS" | "PENDING"; onFailure: "PASS" | "PENDING" | "BLOCK" }
interface WireWord { id: number; word: string; active: boolean; action: "PENDING" | "REVISE" | "BLOCK" }
function fromItem(row: WireItem): ModerationItem {
  const s = row.snapshot;
  return {
    id: row.targetId, type: row.targetType, postId: row.targetType === "POST" ? row.targetId : 0,
    communityId: s.communityId, sectionId: s.sectionId,
    author: { id: s.authorId, displayName: s.authorName, username: s.authorUsername, avatarUrl: s.authorAvatarUrl ?? null },
    title: s.title, body: s.body, status: statusForVerdict[row.status], createdAt: s.publishedAt, revision: row.revision,
  };
}
function fromAudit(row: WireRecord): ModerationAuditEntry {
  return { ...row, verdict: row.result, modelReviewId: row.aiReviewResultId, matches: [] };
}
function fromAi(row: WireAI): ModerationModelReview {
  return { ...row, matchedRules: row.matchedRules ?? [], risk: row.riskLevel, fallbackReason: row.failureReason, modelVersion: row.modelVersion ?? "",
    recommendation: row.recommendation === "PASS" ? "PASS" : row.recommendation === "BLOCK" || row.recommendation === "HIDE" ? "REJECT"
      : row.recommendation === "PENDING" || row.recommendation === "REVIEW" ? "REVIEW" : null };
}
function fromPolicy(row: WirePolicy): CommunityModerationPolicy {
  return { mode: row.mode ?? (row.aiEnabled ? "MODEL" : "PASS"), rules: row.modelRules ?? [],
    lowAction: row.lowRisk === "PENDING" ? "REVIEW" : "PASS", mediumAction: row.mediumRisk === "PENDING" ? "REVIEW" : "PASS",
    highAction: "REVIEW", fallbackAction: row.onFailure === "PENDING" ? "REVIEW" : row.onFailure === "BLOCK" ? "REJECT" : "PASS" };
}
function fromWord(row: WireWord, scope: number | "platform"): SensitiveWord {
  return { id: row.id, term: row.word, enabled: row.active, action: row.action === "PENDING" ? "REVIEW" : row.action,
    scope: scope === "platform" ? "PLATFORM" : "COMMUNITY" };
}
async function readDetail(type: ModerationTargetType, id: number, signal?: AbortSignal): Promise<ModerationItemDetail> {
  if (__MOCK_MODE__) return managementRequest<ModerationItemDetail>(moderationTargetPath(type, id), { signal });
  const [{ item, records }, reviews] = await Promise.all([
    managementRequest<{ item: WireItem; records: WireRecord[] }>(liveModerationPath(type, id), { signal }),
    managementRequest<WireAI[]>(`/moderation/${id}/ai-reviews${queryString({ targetType: type })}`, { signal }),
  ]);
  const allowed: ModerationVerdict[] = item.status === "DELETE" ? [] : item.status === "PASS" ? ["HIDE", "DELETE"]
    : item.status === "HIDE" ? ["PASS", "DELETE"] : ["PASS", "HIDE", "DELETE"];
  return { ...fromItem(item), attachments: [], liveAttachments: item.snapshot.attachments,
    audit: records.map(fromAudit), reviews: reviews.map(fromAi), allowed };
}
export class ReviewReadbackError extends Error {}

export const moderationApi = {
  file: (target: { type: ModerationTargetType; id: number }, fileId: number, signal: AbortSignal) =>
    managementRequest<FileSummary>(`${moderationTargetPath(target.type, target.id)}/files/${fileId}`, { signal }),
  content: (target: { type: ModerationTargetType; id: number }, fileId: number, variant: "original" | "poster", signal: AbortSignal) =>
    managementRequest<Blob>(`${moderationTargetPath(target.type, target.id)}/files/${fileId}/content?variant=${variant}`, { signal }),
  list: async (query: ModerationQuery, signal: AbortSignal): Promise<PageResult<ModerationItem>> => {
    if (__MOCK_MODE__) return managementRequest<PageResult<ModerationItem>>(`${root}${queryString(query)}`, { signal });
    const { type, status, dateFrom, dateTo, ...fields } = query;
    const data = await managementRequest<PageResult<WireItem>>(`/moderation${queryString({
      ...fields, targetType: type, status: status ? verdictForStatus[status] : undefined, from: dateFrom, to: dateTo,
    })}`, { signal });
    return { ...data, items: data.items.map(fromItem) };
  },
  detail: readDetail,
  review: async (type: ModerationTargetType, id: number, data: ReviewContentInput) => {
    if (__MOCK_MODE__) return managementRequest<ModerationItemDetail>(`${moderationTargetPath(type, id)}/review`, { method: "POST", data });
    const verdict = data.verdict === "REJECT" ? "HIDE" : data.verdict === "RESTORE" ? "PASS" : data.verdict;
    await managementRequest(`/moderation/${id}/review`, { method: "POST", data: {
      targetType: type, verdict, reason: data.reason, revision: data.revision,
    } });
    try { return await readDetail(type, id); }
    catch { throw new ReviewReadbackError("已提交，暂时无法读取最新结果。请重新读取内容。"); }
  },
  policy: async (id: number, scope: ModerationPolicyScope, signal: AbortSignal) => __MOCK_MODE__
    ? managementRequest<CommunityModerationPolicy>(`${communityAdminPath(id)}/moderation-policy${queryString({ scope })}`, { signal })
    : fromPolicy(await managementRequest<WirePolicy>(`/communities/${id}/moderation${queryString({ scope })}`, { signal })),
  savePolicy: async (id: number, scope: ModerationPolicyScope, data: CommunityModerationPolicy) => {
    if (__MOCK_MODE__) return managementRequest<CommunityModerationPolicy>(`${communityAdminPath(id)}/moderation-policy${queryString({ scope })}`, { method: "PUT", data });
    return fromPolicy(await managementRequest<WirePolicy>(`/communities/${id}/moderation${queryString({ scope })}`, { method: "PUT", data: {
      mode: data.mode, modelRules: data.rules,
      lowRisk: data.lowAction === "REVIEW" ? "PENDING" : "PASS", mediumRisk: data.mediumAction === "PASS" ? "PASS" : "PENDING",
      onFailure: { PASS: "PASS", REVIEW: "PENDING", REJECT: "BLOCK" }[data.fallbackAction],
    } }));
  },
  preview: (id: number, scope: ModerationPolicyScope, data: ModerationPreviewInput) => managementRequest<ModerationPreviewResult>(
    `${__MOCK_MODE__ ? communityAdminPath(id) + "/moderation-policy" : `/communities/${id}/moderation`}/preview${queryString({ scope })}`, { method: "POST", data }),
  words: async (scope: number | "platform", query: PaginationQuery & { keyword?: string; state?: "enabled" | "disabled" }, signal: AbortSignal) => {
    if (__MOCK_MODE__) return managementRequest<PageResult<SensitiveWord>>(`${wordPath(scope)}${queryString(query)}`, { signal });
    const words = (await managementRequest<WireWord[]>(`/sensitive-words${liveWordScope(scope)}`, { signal }))
      .filter(word => (!query.keyword || word.word.toLowerCase().includes(query.keyword.toLowerCase())) &&
        (!query.state || word.active === (query.state === "enabled")));
    const page = query.page ?? 1, pageSize = query.pageSize ?? 20;
    return { items: words.slice((page - 1) * pageSize, page * pageSize).map((row) => fromWord(row, scope)), total: words.length, page, pageSize };
  },
  saveWord: async (scope: number | "platform", id: number | undefined, data: SensitiveWordInput) => {
    if (__MOCK_MODE__) return managementRequest<SensitiveWord>(id === undefined ? wordPath(scope) : `${wordPath(scope)}/${id}`, { method: id === undefined ? "POST" : "PUT", data });
    const route = id === undefined ? "/sensitive-words" : `/sensitive-words/${id}`;
    return fromWord(await managementRequest<WireWord>(route + liveWordScope(scope), { method: id === undefined ? "POST" : "PATCH", data: {
      word: data.term, active: data.enabled, action: data.action === "REVIEW" ? "PENDING" : data.action,
    } }), scope);
  },
  deleteWord: (scope: number | "platform", id: number) =>
    managementRequest<null>(__MOCK_MODE__ ? `${wordPath(scope)}/${id}` : `/sensitive-words/${id}${liveWordScope(scope)}`, { method: "DELETE" }),
  rejections: (id: number, query: PaginationQuery, signal: AbortSignal) =>
    managementRequest<PageResult<ModerationAuditEntry>>(`${__MOCK_MODE__ ? `${communityAdminPath(id)}/rejected-submissions` : `/communities/${id}/moderation/blocked`}${queryString(query)}`, { signal }),
};
