import { useState } from "react";
import { AdminForm, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { liveDrive } from "@/services/live-drive";
import { themeApi, type LiveTheme, type LiveThemeInput } from "@/services/customization";
import { CommunityThemePreview } from "@/components/CommunityThemePreview";

export function ThemeSettings({ id }: { id: number }) {
  const theme = useAdminRead((signal) => themeApi.get(id, signal), [id]);
  return <AdminRead result={theme}>{(initial) => <ThemeForm id={id} initial={initial} />}</AdminRead>;
}

function ThemeForm({ id, initial }: { id: number; initial: LiveTheme }) {
  const [draft, setDraft] = useState<LiveThemeInput>(initial);
  const [preview, setPreview] = useState(initial);
  const [page, setPage] = useState(1);
  const files = useAdminRead((signal) => liveDrive.list(id, page, signal), [id, page]);
  const write = useAdminWrite();
  const set = (value: Partial<LiveThemeInput>) => setDraft((state) => ({ ...state, ...value }));
  return <>
    <CommunityThemePreview theme={preview}><strong>社区主题预览</strong></CommunityThemePreview>
    <AdminForm label="保存社区主题" busy={write.pending} save={async () => { const result = await themeApi.save(id, draft); setDraft(result); setPreview(result); }}>
      <label className="management-field">主题颜色<input type="color" value={draft.accentColor} onChange={(event) => set({ accentColor: event.target.value })} /></label>
      <label className="management-field">显示模式<select className="text-input" value={draft.mode} onChange={(event) => set({ mode: event.target.value as LiveThemeInput["mode"] })}>
        <option value="SYSTEM">跟随系统</option><option value="LIGHT">浅色</option><option value="DARK">深色</option>
      </select></label>
      <AdminRead result={files}>{({ items, total, pageSize }) => <>
        <label className="management-field">社区共享背景图片<select className="text-input" value={draft.backgroundFileId ?? ""}
          onChange={(event) => set({ backgroundFileId: event.target.value || null })}>
          <option value="">无背景图片</option>
          {draft.backgroundFileId && !items.some(({ id }) => id === draft.backgroundFileId) ? <option value={draft.backgroundFileId}>已选图片（不在当前页）</option> : null}
          {items.filter(({ kind }) => kind === "IMAGE").map(({ id, name }) => <option value={id} key={id}>{name}</option>)}
        </select></label>
        {total > pageSize ? <div className="management-actions"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页图片</button>
          <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>下一页图片</button></div> : null}
      </>}</AdminRead>
      <div className="management-actions">
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => { setPreview(await themeApi.preview(id, draft)); })}>预览主题</button>
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          const saved = await themeApi.reset(id); setDraft(saved); setPreview(saved);
        })}>恢复默认主题</button>
      </div>
      {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    </AdminForm>
  </>;
}
