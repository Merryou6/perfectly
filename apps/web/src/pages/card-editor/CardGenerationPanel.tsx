import { useEffect, useRef, useState } from "react";
import type { CardGenerationAudit, CardIssue, CommunityPageSchema, GeneratedCardDraft } from "@perfectly/contracts";
import { cardsApi } from "@/services/api";
import { cardDataApi } from "@/services/card-data";
import { ApiError } from "@/services/transport";
import { fullDate } from "@/utils/date";
import { schemaIssues } from "@/utils/community-cards";

export function GenerationAudit({ audit }: { audit: CardGenerationAudit }) {
  return <div className="editor-card-audit">
    <p>{audit.summary}</p>
    <p>{audit.model.provider} / {audit.model.name} v{audit.model.version} · {audit.createdBy.displayName} · {fullDate(audit.createdAt)}</p>
    <details>
      <summary>生成需求与变更</summary>
      <p>{audit.prompt}</p>
      {audit.baseVersionId !== null && <p>基准版本 ID {audit.baseVersionId}</p>}
      <ul>{audit.changes.map(({ path, label, kind, before, after }) => <li key={path}>
        <strong>{label}</strong> <code>{path}</code>
        {kind !== "added" && <div>原值 <code>{before}</code></div>}
        {kind !== "removed" && <div>新值 <code>{after}</code></div>}
      </li>)}</ul>
    </details>
  </div>;
}

interface Candidate {
  draft: GeneratedCardDraft;
  baseline: CommunityPageSchema;
  issues: CardIssue[];
}

export function CardGenerationPanel({
  communityId, pageKey, schema, publishedId, acceptedId, locked, onPreview, onAccept,
}: {
  communityId: number;
  pageKey: string;
  schema: CommunityPageSchema;
  publishedId: number | null;
  acceptedId?: number;
  locked: boolean;
  onPreview: (draft: CommunityPageSchema | null, baseline: CommunityPageSchema) => void;
  onAccept: (draft: GeneratedCardDraft) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [candidate, setCandidate] = useState<Candidate>();
  const [pending, setPending] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController>();
  const latest = useRef({ schema, locked });
  latest.current = { schema, locked };
  useEffect(() => () => controller.current?.abort(), [schema, locked]);
  const current = candidate?.baseline === schema && candidate.issues.length === 0 ? candidate : undefined;

  async function generate() {
    if (controller.current || !prompt.trim()) return;
    const operation = new AbortController();
    controller.current = operation;
    setPending(true);
    setError("");
    const baseVersionId = current?.draft.audit.id ?? acceptedId ?? publishedId ?? undefined;
    try {
      const draft = await cardsApi.generate(communityId, pageKey, {
        prompt: prompt.trim(), basePublishedVersionId: publishedId, baseVersionId,
        ...(current ? {} : { baseSchema: schema }),
      }, operation.signal);
      const local = schemaIssues(draft.schema);
      const issues = local.length ? local : await cardDataApi.validate(communityId, pageKey, draft.schema, operation.signal);
      if (latest.current.schema !== schema || latest.current.locked || operation.signal.aborted) return;
      setCandidate({ draft, baseline: schema, issues });
      onPreview(issues.length ? null : draft.schema, schema);
    } catch (err) {
      if (!operation.signal.aborted && latest.current.schema === schema && !latest.current.locked) {
        const message = err instanceof Error ? err.message : "未能生成草稿";
        setError(err instanceof ApiError && err.statusCode === 422 ? `暂不支持 · ${message}` : message);
      }
    } finally {
      if (controller.current === operation) {
        controller.current = undefined;
        setPending(false);
      }
    }
  }

  async function discard() {
    if (!candidate || discarding) return;
    setDiscarding(true);
    setError("");
    try {
      await cardsApi.discardGenerated(communityId, pageKey, candidate.draft.audit.id);
      setCandidate(undefined);
      onPreview(null, schema);
    } catch (err) {
      setError(err instanceof Error ? err.message : "未能放弃草稿");
    } finally {
      setDiscarding(false);
    }
  }

  return <section className="card-editor-section" aria-label="自然语言生成卡片">
    <h2 className="card-editor-section__title">自然语言生成卡片</h2>
    <label className="editor-field field-label">页面需求
      <textarea className="text-area" maxLength={1000} value={prompt}
        placeholder="例如：页面改成两列，增加最新帖子和排行榜"
        onChange={(event) => setPrompt(event.target.value)} />
    </label>
    <div className="editor-preview-controls">
      <button type="button" className="secondary-button" disabled={pending || discarding || !prompt.trim()}
        onClick={() => void generate()}>{pending ? "正在生成" : current ? "继续生成" : "生成草稿"}</button>
      {pending && <button type="button" className="text-button" onClick={() => controller.current?.abort()}>取消生成</button>}
    </div>
    {error && <p role="alert" className="form-error">{error}</p>}
    {candidate && <section aria-label="生成草稿" className="editor-version-diff">
      <GenerationAudit audit={candidate.draft.audit} />
      {candidate.baseline !== schema && <p role="status">页面已编辑，请基于最新编辑重新生成。</p>}
      {candidate.issues.length > 0 && <ul className="form-error" role="alert">
        {candidate.issues.map(({ path, message }) => <li key={path}>{path} · {message}</li>)}
      </ul>}
      <div className="editor-preview-controls">
        <button type="button" className="secondary-button" disabled={!current || pending || discarding} onClick={() => {
          if (!current) return;
          onAccept(current.draft);
          onPreview(null, schema);
          setCandidate(undefined);
        }}>接受草稿</button>
        <button type="button" className="text-button" disabled={pending || discarding} onClick={() => void discard()}>放弃草稿</button>
      </div>
    </section>}
  </section>;
}
