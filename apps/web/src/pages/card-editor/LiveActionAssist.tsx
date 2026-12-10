import { useEffect, useRef, useState } from "react";
import type { BackendCommunityCard, CommunityCardAction } from "@perfectly/contracts";
import { suggestLiveCardAction, type LiveActionSuggestion } from "@/services/live-cards";

const labels: Record<CommunityCardAction, string> = {
  "browse-posts": "浏览帖子", "publish-post": "发布帖子", "join-community": "加入社区",
  "view-post": "打开帖子详情", "filter-posts": "筛选分区", refresh: "刷新数据",
};

export function LiveActionAssist({ id, pageKey, card, apply }: {
  id: number; pageKey: string; card: BackendCommunityCard; apply: (patch: Partial<BackendCommunityCard>) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<{ data: LiveActionSuggestion; source: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController>();
  const current = JSON.stringify(card);
  useEffect(() => () => operation.current?.abort(), []);
  async function generate() {
    if (operation.current) return;
    const control = new AbortController();
    operation.current = control; setBusy(true); setResult(undefined); setError("");
    try {
      const data = await suggestLiveCardAction(id, pageKey, card, prompt.trim(), control.signal);
      if (!control.signal.aborted) setResult({ data, source: current });
    } catch (err) {
      if (!control.signal.aborted) setError(err instanceof Error ? err.message : "无法生成动作建议");
    } finally {
      if (operation.current === control) operation.current = undefined;
      if (!control.signal.aborted) setBusy(false);
    }
  }

  const draft = result?.data;
  return <details className="editor-live-binding">
    <summary>用自然语言生成此卡片动作</summary>
    <label className="editor-field field-label">动作需求<textarea className="text-area" maxLength={500} value={prompt} disabled={busy}
      placeholder="例如：点击后只刷新这张卡片的数据"
      onChange={(event) => { setPrompt(event.target.value); setResult(undefined); setError(""); }} /></label>
    <button className="secondary-button" type="button" disabled={busy || !prompt.trim()} onClick={() => void generate()}>
      {busy ? "正在生成动作建议" : "生成动作建议"}
    </button>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    {draft ? <section className="editor-version-diff" aria-label="动作建议预览">
      <strong>{draft.action ? labels[draft.action] : "需求超出当前动作范围"}</strong>
      <p>{draft.summary}</p>
      {draft.scope ? <p>{draft.scope}</p> : null}
      {draft.actionParams?.postId ? <small>目标帖子编号：{draft.actionParams.postId}</small> : null}
      {draft.actionParams?.sectionId ? <small>目标分区编号：{draft.actionParams.sectionId}</small> : null}
      {draft.unsupported.length ? <ul>{draft.unsupported.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
      {draft.model ? <p className="muted">模型：{draft.model.provider} / {draft.model.modelName}</p> : null}
      {draft.action && result?.source !== current ? <p role="status">卡片已修改，请重新生成建议。</p> : null}
      {draft.action ? <button className="secondary-button" type="button" disabled={result?.source !== current} onClick={() => {
        apply({ action: draft.action, actionParams: draft.actionParams });
        setResult(undefined); setPrompt("");
      }}>应用到当前草稿</button> : null}
      <p className="muted">应用只改本地草稿，不会保存、发布或执行动作。</p>
    </section> : null}
  </details>;
}
