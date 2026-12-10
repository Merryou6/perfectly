import { useEffect, useRef, useState } from "react";
import type { BackendCommunityPageSchema } from "@perfectly/contracts";
import { LiveCardPreview } from "@/components/LiveCommunityCards";
import { liveCardEditor, type LiveDataRows } from "@/services/live-cards";

export function LiveEditorPreview({ schema, memberView, counts, communityId, pageKey }: {
  schema: BackendCommunityPageSchema; memberView: boolean; counts: { memberCount: number; postCount: number };
  communityId: number; pageKey: string;
}) {
  const [loaded, setLoaded] = useState<{ schema: BackendCommunityPageSchema; rows: Array<{ cardId: string; data: LiveDataRows }> }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const operation = useRef<AbortController>();
  useEffect(() => () => operation.current?.abort(), []);
  async function load() {
    if (operation.current) return;
    const control = new AbortController();
    operation.current = control; setBusy(true); setError("");
    try {
      const rows = await liveCardEditor.preview(communityId, pageKey, schema, control.signal);
      if (!control.signal.aborted) setLoaded({ schema, rows });
    } catch (err) {
      if (!control.signal.aborted) setError(err instanceof Error ? err.message : "无法读取预览数据");
    } finally {
      if (operation.current === control) operation.current = undefined;
      if (!control.signal.aborted) setBusy(false);
    }
  }
  return <>
    {schema.cards.some((card) => card.binding && card.enabled !== false) ? <div className="editor-preview-controls">
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void load()}>
        {busy ? "正在读取预览数据" : "读取预览数据"}
      </button>
      <small>只读预览，不会执行卡片动作。</small>
    </div> : null}
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    <LiveCardPreview schema={schema} memberView={memberView} counts={counts} previewRows={loaded?.schema === schema ? loaded.rows : undefined} />
  </>;
}
