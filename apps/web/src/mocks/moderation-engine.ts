import type {
  CommunityModerationPolicy, ContentModerationNotice, ModelReviewStatus, ModerationAuditEntry, ModerationModelReview,
  ModerationPolicyScope, ModerationPreviewInput, ModerationPreviewResult, ModerationRisk, ModerationTargetType,
} from "@perfectly/contracts";
import type { MockState } from "./fixtures";
import { MockError } from "./router";

export interface ModerationScenario {
  status: ModelReviewStatus;
  risk?: ModerationRisk;
  labels?: string[];
  rationale?: string;
}

export type ModerationHistory = { reviews: ModerationModelReview[]; audit: ModerationAuditEntry[]; notice?: ContentModerationNotice };
export type AuditData = Omit<ModerationAuditEntry, "id" | "createdAt">;
export const historyKey = (type: ModerationTargetType, id: number) => `${type}:${id}`;
export function policyOf(state: MockState, id: number, scope: ModerationPolicyScope = "CONTENT"): CommunityModerationPolicy {
  const stored = (scope === "CLOUD" ? state.cloudModerationPolicies?.[id] : state.moderationPolicies?.[id]) as
    (CommunityModerationPolicy & { enabled?: boolean }) | undefined;
  return { lowAction: stored?.lowAction ?? "PASS", mediumAction: stored?.mediumAction ?? null, highAction: "REVIEW",
    fallbackAction: stored?.fallbackAction ?? "PASS", mode: stored?.mode ?? (stored?.enabled === false ? "PASS" : "MODEL"), rules: stored?.rules ?? [] };
}
export const historyOf = (state: MockState, type: ModerationTargetType, id: number) => state.moderationHistory?.[historyKey(type, id)];

export function addAudit(state: MockState, history: ModerationHistory, entry: AuditData) {
  history.audit.push({ ...entry, id: state.nextId++, createdAt: new Date().toISOString() });
}

const normalize = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\p{Cf}\s]+/gu, "");

export function wordKey(word: string) {
  const key = normalize(word);
  if (!key) throw new MockError(400, "词条必须包含可匹配字符");
  return key;
}

export function wordsOf(state: MockState, scope: number | "platform") {
  return state.sensitiveWords?.[scope] ?? [];
}

function matchingWords(state: MockState, communityId: number, text: string) {
  const normalized = normalize(text);
  return [...wordsOf(state, "platform"), ...wordsOf(state, communityId)]
    .filter(word => word.enabled && normalized.includes(normalize(word.term)))
    .map(({ id, term, scope, action }) => ({ wordId: id, term, scope, action }));
}

function modelAction(policy: CommunityModerationPolicy, risk: ModerationRisk | null) {
  return risk === "HIGH" ? policy.highAction : risk === "MEDIUM" ? policy.mediumAction ?? "REVIEW"
    : risk === "LOW" ? policy.lowAction : policy.fallbackAction;
}

export function previewSubmission(state: MockState, communityId: number, scope: ModerationPolicyScope, input: ModerationPreviewInput): ModerationPreviewResult {
  const policy = policyOf(state, communityId, scope);
  const matches = matchingWords(state, communityId, input.text);
  if (matches.length) return { source: "WORD", wordHits: matches.length, action: matches.some(rule => rule.action === "BLOCK") ? "REJECT"
    : matches.some(rule => rule.action === "REVISE") ? "REVISE" : "REVIEW" };
  if (policy.mode === "MANUAL") return { action: "REVIEW", source: "MANUAL" };
  const failure = input.modelResult === "FAILURE";
  const risk = input.modelResult === "FAILURE" ? null : input.modelResult ?? "LOW";
  const action = policy.mode === "PASS" ? "PASS" : modelAction(policy, risk);
  if (action === "PASS" && scope === "CONTENT" && input.sectionReview) return { action: "REVIEW", source: "SECTION" };
  return { action, source: policy.mode === "PASS" ? "PASS" : failure ? "FAILURE" : "MODEL" };
}

export function evaluateSubmission(
  state: MockState, communityId: number, text: string, reviewRequired: boolean, scenario?: ModerationScenario,
  scope: ModerationPolicyScope = "CONTENT",
) {
  const policy = policyOf(state, communityId, scope);
  const matches = matchingWords(state, communityId, text);
  const blocked = matches.some(({ action }) => action === "BLOCK") ? "BLOCK"
    : matches.some(({ action }) => action === "REVISE") ? "REVISE" : null;
  if (blocked) {
    const reason = blocked === "BLOCK" ? "内容未通过文本检查" : "请修改内容后重新提交";
    const scope = state.rejectedSubmissions ??= {};
    (scope[communityId] ??= []).unshift({
      id: state.nextId++, source: "RULE", verdict: blocked, actor: null, modelReviewId: null, matches,
      reason, createdAt: new Date().toISOString(),
    });
    throw new MockError(422, reason, true);
  }

  const status = scenario?.status ?? "SUCCESS";
  const risk = status === "SUCCESS" ? scenario?.risk ?? "LOW" : null;
  const review = matches.some(({ action }) => action === "REVIEW");
  const modelUsed = policy.mode === "MODEL" && !review;
  const decision = modelUsed ? modelAction(policy, risk) : "PASS";
  const action = decision === "REJECT" ? "REJECT"
    : reviewRequired || review || policy.mode === "MANUAL" || decision === "REVIEW" ? "REVIEW" : "PASS";
  const result = action === "REJECT" ? "REJECTED" as const : action === "REVIEW" ? "PENDING" as const : "PUBLISHED" as const;
  return { result, modelUsed, status, risk, scenario, matches, review, reviewRequired };
}

export function recordSubmission(
  state: MockState, type: ModerationTargetType, id: number, evaluation: ReturnType<typeof evaluateSubmission>,
) {
  const { result, modelUsed, status, risk, scenario, matches, review, reviewRequired } = evaluation;
  const history = ((state.moderationHistory ??= {})[historyKey(type, id)] ??= { audit: [], reviews: [] });
  const call: ModerationModelReview | null = modelUsed ? {
    id: state.nextId++, status, risk, labels: status === "SUCCESS" ? scenario?.labels ?? ["常规内容"] : [],
    recommendation: risk === null ? null : risk === "LOW" ? "PASS" : "REVIEW",
    rationale: status === "SUCCESS" ? scenario?.rationale ?? "模拟模型审核结果" : null,
    provider: "模拟审核", modelName: "perfectly-review", modelVersion: "fixture-1",
    createdAt: new Date().toISOString(), latencyMs: status === "TIMEOUT" ? 3000 : 42,
    fallbackReason: status === "TIMEOUT" ? "模型调用超时" : status === "ERROR" ? "模型调用失败"
      : status === "INVALID_OUTPUT" ? "模型输出格式无效" : null,
  } : null;
  if (call) history.reviews.push(call);
  const fallback = Boolean(call?.fallbackReason);
  const reason = result === "PENDING" ? "内容等待人工审核"
    : result === "REJECTED" ? "内容未通过审核" : fallback ? "内容已通过降级审核" : "内容已通过审核";
  addAudit(state, history, {
    source: fallback ? "FALLBACK" : review || reviewRequired || !call ? "RULE" : "AI",
    verdict: result === "PENDING" ? "PENDING" : result === "REJECTED" ? "REJECT" : "PASS",
    reason, actor: null, matches, modelReviewId: call?.id ?? null,
  });
  history.notice = { reason, result, ...(fallback && result === "PUBLISHED" ? { fallback: true } : {}) };
  return result;
}

export function authorNotice(state: MockState, type: ModerationTargetType, id: number) {
  return historyOf(state, type, id)?.notice;
}
