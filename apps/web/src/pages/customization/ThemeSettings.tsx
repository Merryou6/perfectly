import type { CommunityAdminDetail } from "@perfectly/contracts";
import { confirmAction } from "@/services/navigation";
import { DropdownSelect } from "@/components/DropdownSelect";
import { useEffect, useState } from "react";
import { AdminForm, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { liveDrive } from "@/services/live-drive";
import { themeApi, type LiveTheme, type LiveThemeInput } from "@/services/customization";
import { CommunityThemePreview } from "@/components/CommunityThemePreview";

type Props = { id: number; community?: CommunityAdminDetail; onDirty?: (value: boolean) => void };
export function ThemeSettings({ id, ...props }: Props) {
  const theme = useAdminRead((signal) => themeApi.manage(id, signal), [id]);
  return <AdminRead result={theme}>{(initial) => <ThemeForm id={id} {...props} initial={initial} />}</AdminRead>;
}

function ThemeForm({ id, initial, community, onDirty }: Props & { initial: LiveTheme }) {
  const [previewing, setPreviewing] = useState(false);
  const [draft, setDraft] = useState<LiveThemeInput>(initial);
  const [saved, setSaved] = useState(initial);
  const [preview, setPreview] = useState(initial);
  const dirty = draft.mode !== saved.mode || draft.accentColor.toLowerCase() !== saved.accentColor.toLowerCase() ||
    draft.backgroundFileId !== saved.backgroundFileId;
  useEffect(() => onDirty?.(dirty), [dirty, onDirty]);
  const background = draft.backgroundFileId === saved.backgroundFileId ? saved : preview;
  const needsPreview = draft.backgroundFileId !== null && draft.backgroundFileId !== background.backgroundFileId;
  const accept = (value: LiveTheme) => { setSaved(value); setDraft(value); setPreview(value); };
  const [page, setPage] = useState(1);
  const files = useAdminRead((signal) => liveDrive.manage(id, page, signal), [id, page]);
  const write = useAdminWrite();
  const set = (value: Partial<LiveThemeInput>) => {
    setDraft(state => ({ ...state, ...value }));
  };
  return <div className="theme-workspace" data-preview={community && previewing}>
    {community && <div className="theme-picker management-tabs">
      <button className="secondary-button" aria-pressed={!previewing} onClick={() => setPreviewing(false)}>主题设置</button>
      <button className="secondary-button" aria-pressed={previewing} onClick={() => setPreviewing(true)}>查看效果</button>
    </div>}
    <AdminForm label="保存社区主题" busy={write.pending} disabled={!dirty} save={async () => accept(await themeApi.save(id, draft))}>
      <label className="management-field">主题颜色<input type="color" value={draft.accentColor} onChange={(event) => set({ accentColor: event.target.value })} /></label>
      <label className="management-field">显示模式
        <DropdownSelect
          label="显示模式"
          value={draft.mode}
          options={[{ value: "SYSTEM", label: "跟随系统" }, { value: "LIGHT", label: "浅色" }, { value: "DARK", label: "深色" }]}
          onChange={(nextValue) => set({ mode: nextValue as LiveThemeInput["mode"] })}
        />
      </label>
      <AdminRead result={files}>{({ items, total, pageSize }) => <>
        <label className="management-field">社区共享背景图片
          <DropdownSelect
            label="社区共享背景图片"
            value={draft.backgroundFileId ?? ""}
            options={[
              { value: "", label: "无背景图片" },
              ...(draft.backgroundFileId && !items.some(({ id }) => id === draft.backgroundFileId) ? [{ value: draft.backgroundFileId, label: "已选图片（不在当前页）" }] : []),
              ...(items.filter(({ kind }) => kind === "IMAGE").map(({ id, name }) => ({ value: id, label: name }))),
            ]}
            onChange={(nextValue) => set({ backgroundFileId: nextValue || null })}
          />
        </label>
        {total > pageSize ? <div className="management-actions"><button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页图片</button>
          <button type="button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>下一页图片</button></div> : null}
      </>}</AdminRead>
      <small className="management-wide">颜色和明暗即时预览。{needsPreview ? "请加载新背景查看效果。" : "保存后对社区生效。"}</small>
      <div className="management-actions">
        {needsPreview && <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          setPreview(await themeApi.preview(id, draft)); setPreviewing(true);
        })}>加载背景预览</button>}
        <button type="button" className="secondary-button" disabled={write.pending} onClick={() => void write.run(async () => {
          if (!await confirmAction({ title: "恢复默认主题？", content: "默认主题将立即应用到当前社区。", confirmText: "确认恢复" })) return false;
          accept(await themeApi.reset(id));
        })}>恢复默认主题</button>
      </div>
      {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    </AdminForm>
    <section className="theme-sample"><h3>社区主题预览</h3>
      <CommunityThemePreview theme={{ ...draft, backgroundUrl: needsPreview || !draft.backgroundFileId ? null : background.backgroundUrl }}>
        <strong>{community?.name || "社区首页"}</strong><p>{community?.description}</p>
        <div><b>全部</b>{community?.sections.filter(s => s.status === "NORMAL").slice(0, 3).map(s => <span key={s.id}>{s.name}</span>)}</div>
        <hr /><strong>帖子标题示例</strong><p>正文和图片会显示在这里。</p>
      </CommunityThemePreview>
      <small>{needsPreview ? "新背景尚未加载。" : dirty ? "预览中，尚未保存。" : "当前社区主题"}</small>
    </section>
  </div>;
}
