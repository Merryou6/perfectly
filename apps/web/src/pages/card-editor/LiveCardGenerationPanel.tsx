import { useEffect, useRef, useState } from "react";
import { liveCardsApi, type LiveCardDraft } from "@/services/live-cards";
import { LiveEditorPreview } from "./LiveEditorPreview";
import { confirmAction } from "@/services/navigation";

export function LiveCardGenerationPanel({ communityId, pageKey, counts, afterPublish, onTransientChange }: {
  communityId: number; pageKey: string; counts: { memberCount: number; postCount: number }; afterPublish: () => Promise<void>; onTransientChange: (active: boolean) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [draft, setDraft] = useState<LiveCardDraft>();
  const [viewport, setViewport] = useState(0);
  const [member, setMember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController>();
  useEffect(() => onTransientChange(Boolean(prompt.trim() || draft || busy)), [prompt, draft, busy, onTransientChange]);
  useEffect(() => () => operation.current?.abort(), [communityId, pageKey]);
  const run = async (action: (signal: AbortSignal) => Promise<void>) => {
    if (operation.current) return;
    const control = new AbortController();
    operation.current = control;
    setBusy(true);
    setError("");
    try { await action(control.signal); }
    catch (err) { if (!control.signal.aborted) setError(err instanceof Error ? err.message : "操作失败，请重试"); }
    finally {
      if (operation.current === control) operation.current = undefined;
      if (!control.signal.aborted) setBusy(false);
    }
  };
  const changeDraft = (mode: "discard" | "publish") => void run(async (signal) => {
    if (!draft?.pageId || !draft.versionId) return;
    if (mode === "discard") {
      await liveCardsApi.discard(draft.pageId, draft.versionId, signal);
      if (!signal.aborted) setDraft(undefined);
      return;
    }
    if (!await confirmAction({ title: "发布生成的页面", content: "将此草稿设为当前公开页面？旧版仍可回滚。", confirmText: "发布" })) return;
    signal.throwIfAborted();
    await liveCardsApi.publish(draft.pageId, draft.versionId, signal);
    if (!signal.aborted) { setDraft(undefined); await afterPublish(); }
  });

  return <section className="card-editor-section" aria-label="自然语言生成卡片">
    <h2 className="card-editor-section__title">自然语言生成卡片</h2>
    <p className="muted">首次生成以服务器保存的草稿为基础；继续修改会读取上一版生成草稿，不会更改线上版本。</p>
    <label className="editor-field field-label">页面需求
      <textarea className="text-area" maxLength={500} value={prompt}
        placeholder="例如：增加欢迎卡片和最新帖子" disabled={busy}
        onChange={(event) => setPrompt(event.target.value)} />
    </label>
    <button type="button" className="secondary-button" disabled={busy || !prompt.trim()}
      onClick={() => void run(async (signal) => {
        const previous = draft;
        const result = await liveCardsApi.generate(communityId, pageKey, prompt.trim(), signal, previous?.versionId ?? undefined);
        if (!signal.aborted) setDraft(result.status === "UNSUPPORTED" && previous?.versionId
          ? { ...previous, unsupported: result.unsupported, changeSummary: result.changeSummary } : result);
      })}>{busy ? "处理中…" : draft?.versionId ? "继续修改草稿" : "生成草稿"}</button>
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    {draft ? <section className="editor-version-diff" aria-label="生成草稿预览">
      <h3>{draft.status === "UNSUPPORTED" ? "未生成可发布草稿" : "生成草稿预览（尚未发布）"}</h3>
      <p>{draft.changeSummary}</p>
      {draft.unsupported.length ? <ul>{draft.unsupported.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
      {draft.model ? <p className="muted">模型：{draft.model.provider} / {draft.model.modelName}</p> : null}
      {draft.diff ? <dl className="profile-field-list" aria-label="生成变更详情">
        <div><dt>新增</dt><dd>{draft.diff.added.join("、") || "无"}</dd></div>
        <div><dt>移除</dt><dd>{draft.diff.removed.join("、") || "无"}</dd></div>
        <div><dt>修改</dt><dd>{draft.diff.changed.join("、") || "无"}</dd></div>
        <div><dt>页面</dt><dd>{[draft.diff.layoutChanged && "布局", draft.diff.themeChanged && "主题", draft.diff.orderChanged && "顺序"].filter(Boolean).join("、") || "无"}</dd></div>
      </dl> : null}
      {draft.schema ? <>
        <div className="editor-preview-controls">
          <div className="editor-viewport-seg">
            {[["自适应", 0], ["手机", 360], ["桌面", 1100]].map(([label, width]) => <button className="secondary-button" type="button"
              key={label} aria-pressed={viewport === width} onClick={() => setViewport(Number(width))}>{label}预览</button>)}
          </div>
          <label><input type="checkbox" checked={member} onChange={(event) => setMember(event.target.checked)} /> 成员视图</label>
        </div>
        <div className="card-preview-scroll" tabIndex={viewport ? 0 : undefined}>
          <div className="card-preview-frame" style={viewport ? { width: viewport } : undefined}>
            <LiveEditorPreview key={draft.versionId} schema={draft.schema} memberView={member} counts={counts} communityId={communityId} pageKey={pageKey} />
          </div>
        </div>
      </> : null}
      {draft.versionId ? <div className="editor-preview-controls">
        <button type="button" className="primary-button" disabled={busy} onClick={() => changeDraft("publish")}>发布此草稿</button>
        <button type="button" className="text-button" disabled={busy} onClick={() => changeDraft("discard")}>放弃草稿</button>
      </div> : null}
    </section> : null}
  </section>;
}
