import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type {
  SensitiveWord, SensitiveWordAction, SensitiveWordInput,
} from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { moderationApi } from "@/services/moderation";
import { confirmAction } from "@/services/navigation";
import { AuditList } from "./ContentReviewPanel";

const wordLabels: Record<SensitiveWordAction, string> = { BLOCK: "拦截提交", REVISE: "提示修改", REVIEW: "转人工审核" };

export function SensitiveWordsPanel({ scope }: { scope: "platform" | number }) {
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [state, setState] = useState<"enabled" | "disabled">();
  const [selected, setSelected] = useState<SensitiveWord | null>();
  const result = useAdminRead((signal) => moderationApi.words(scope, { page, keyword: keyword.trim() || undefined, state }, signal), [scope, page, keyword, state]);
  const removal = useAdminWrite();
  if (selected !== undefined) return <>
    <div className="admin-editor-heading"><h3>{selected ? "编辑词条" : "新建词条"}</h3>
      <button className="text-button" onClick={() => setSelected(undefined)}>返回词条列表</button></div>
    <WordForm word={selected} save={async data => {
      await moderationApi.saveWord(scope, selected?.id, data);
      setSelected(undefined);
      result.retry();
    }} />
  </>;
  return <>
    <p>{scope === "platform" ? "平台词条适用于所有社区。" : "此处只管理当前社区词条，平台词条由平台管理员维护。"}</p>
    <button type="button" className="secondary-button" onClick={() => setSelected(null)}>新建词条</button>
    {scope !== "platform" && <div className="policy-word-filters">
      <input className="text-input" type="search" aria-label="搜索词条" placeholder="搜索词条" value={keyword}
        onChange={event => { setKeyword(event.target.value); setPage(1); }} />
      <DropdownSelect label="词条状态" value={state ?? ""} options={[{ value: "", label: "全部状态" },
        { value: "enabled", label: "已启用" }, { value: "disabled", label: "已停用" }]}
        onChange={value => { setState(value === "enabled" || value === "disabled" ? value : undefined); setPage(1); }} />
    </div>}
    {removal.error ? <p className="form-error" role="alert">{removal.error}</p> : null}
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list" aria-label="词条列表">{data.items.map((word) => <li key={word.id}>
        <div className="management-item-heading">
          <span>{word.term} · {wordLabels[word.action]} · {word.enabled ? "启用" : "停用"}</span>
          <div className="management-actions">
            <button type="button" className="secondary-button" aria-label={"编辑词条 " + word.term} onClick={() => setSelected(word)}>编辑</button>
            <button type="button" className="secondary-button" aria-label={"删除词条 " + word.term} disabled={removal.pending} onClick={() => void removal.run(async () => {
              if (!await confirmAction({ title: "删除词条", content: `删除「${word.term}」后不再用它检查内容，已有处置记录继续保留。`, confirmText: "确认删除" })) return false;
              await moderationApi.deleteWord(scope, word.id);
              setSelected(undefined);
              if (page > 1 && data.items.length === 1) setPage(page - 1);
              else result.retry();
            })}>删除</button>
          </div>
        </div>
      </li>)}</ul> : <p role="status">暂无词条</p>}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </>;
}

function WordForm({ word, save }: { word: SensitiveWord | null; save: (data: SensitiveWordInput) => Promise<void> }) {
  const [data, setData] = useState<SensitiveWordInput>(() => word ?? { term: "", action: "REVIEW", enabled: true });
  const { term, action, enabled } = data;
  return <AdminForm label="保存词条" save={() => save({ term, action, enabled })}>
    <label className="management-field">词条<input className="text-input" required maxLength={64} value={term}
      onChange={(event) => setData({ ...data, term: event.target.value })} /></label>
    <label className="management-field">命中处理
      <DropdownSelect
        label="命中处理"
        value={action}
        options={Object.entries(wordLabels).map(([value, label]) => ({ value, label }))}
        onChange={(nextValue) => setData({ ...data, action: nextValue as SensitiveWordAction })}
      />
    </label>
    <label><input type="checkbox" checked={enabled} onChange={(event) => setData({ ...data, enabled: event.target.checked })} />启用词条</label>
  </AdminForm>;
}

export function RejectedSubmissions({ communityId }: { communityId: number }) {
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => moderationApi.rejections(communityId, { page }, signal), [communityId, page]);
  return <AdminRead result={result}>{(data) => <>
    <AuditList items={data.items} />
    <AdminPager result={data} onPage={setPage} />
  </>}</AdminRead>;
}
