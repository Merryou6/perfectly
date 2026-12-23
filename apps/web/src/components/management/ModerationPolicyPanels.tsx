import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type {
  CommunityModerationPolicy, ModerationPolicyAction, SensitiveWord, SensitiveWordAction, SensitiveWordInput,
} from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { moderationApi } from "@/services/moderation";
import { confirmAction } from "@/services/navigation";
import { AuditList } from "./ContentReviewPanel";

const policyLabels: Record<ModerationPolicyAction, string> = { PASS: "通过", REVIEW: "转人工审核", REJECT: "驳回" };
const wordLabels: Record<SensitiveWordAction, string> = { BLOCK: "拦截提交", REVISE: "提示修改", REVIEW: "转人工审核" };

export function ModerationPolicyPanel({ id }: { id: number }) {
  const result = useAdminRead((signal) => moderationApi.policy(id, signal), [id]);
  return <AdminRead result={result}>{(policy) => <PolicyForm initial={policy} save={async (data) => {
    result.setData(await moderationApi.savePolicy(id, data));
  }} />}</AdminRead>;
}

function PolicyForm({ initial, save }: { initial: CommunityModerationPolicy; save: (data: CommunityModerationPolicy) => Promise<void> }) {
  const [policy, setPolicy] = useState(initial);
  return <>
    <p>规则保存后用于新提交。模型失败时先执行文本检查，再应用降级配置。</p>
    <AdminForm label="保存审核策略" save={() => save(policy)}>
      <div className="management-wide"><label><input type="checkbox" checked={policy.enabled}
        onChange={(event) => setPolicy({ ...policy, enabled: event.target.checked })} />启用模型审核</label></div>
      <PolicyChoice label="低风险（默认通过）" value={policy.lowAction} restrict={!__MOCK_MODE__}
        onChange={(value) => setPolicy({ ...policy, lowAction: value as ModerationPolicyAction })} />
      <PolicyChoice label="中风险" value={policy.mediumAction ?? ""} showDefault={__MOCK_MODE__} restrict={!__MOCK_MODE__}
        onChange={(value) => setPolicy({ ...policy, mediumAction: value || null })} />
      <p className="management-field">高风险转人工审核</p>
      <PolicyChoice label="模型失败且无拦截命中" value={policy.fallbackAction}
        onChange={(value) => setPolicy({ ...policy, fallbackAction: value as ModerationPolicyAction })} />
    </AdminForm>
  </>;
}

function PolicyChoice({ label, value, showDefault = false, restrict = false, onChange }: {
  label: string; value: string; showDefault?: boolean; restrict?: boolean; onChange: (value: ModerationPolicyAction | "") => void;
}) {
  return <label className="management-field">{label}
    <DropdownSelect
      label={label}
      value={value}
      options={[
        ...(showDefault ? [{ value: "", label: "按默认规则转人工" }] : []),
        ...(Object.entries(policyLabels).filter(([value]) => !restrict || value !== "REJECT").map(([value, label]) =>
        ({ value, label }))),
      ]}
      onChange={(nextValue) => onChange(nextValue as ModerationPolicyAction | "")}
    />
  </label>;
}

export function SensitiveWordsPanel({ scope }: { scope: "platform" | number }) {
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<SensitiveWord | null>();
  const result = useAdminRead((signal) => moderationApi.words(scope, { page }, signal), [scope, page]);
  const removal = useAdminWrite();
  return <>
    <p>{scope === "platform" ? "平台词条适用于所有社区。" : "此处只管理当前社区词条，平台词条由平台管理员维护。"}</p>
    <button type="button" className="secondary-button" onClick={() => setSelected(null)}>新建词条</button>
    {selected !== undefined ? <WordForm key={selected?.id ?? "new"} word={selected} save={async (data) => {
      await moderationApi.saveWord(scope, selected?.id, data);
      setSelected(undefined);
      result.retry();
    }} /> : null}
    {removal.error ? <p className="form-error" role="alert">{removal.error}</p> : null}
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list" aria-label="词条列表">{data.items.map((word) => <li key={word.id}>
        <div className="management-item-heading">
          <span>{word.term} · {wordLabels[word.action]} · {word.enabled ? "启用" : "停用"}</span>
          <div className="management-actions">
            <button type="button" className="secondary-button" onClick={() => setSelected(word)}>编辑词条 {word.term}</button>
            <button type="button" className="secondary-button" disabled={removal.pending} onClick={() => void removal.run(async () => {
              if (!await confirmAction({ title: "删除词条", content: "删除后不再用于检查，已有处置记录继续保留。", confirmText: "确认删除" })) return false;
              await moderationApi.deleteWord(scope, word.id);
              setSelected(undefined);
              if (page > 1 && data.items.length === 1) setPage(page - 1);
              else result.retry();
            })}>删除词条 {word.term}</button>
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
