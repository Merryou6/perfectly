import { useEffect, useRef, useState } from "react";
import { BookOpen, CircleCheck, ShieldCheck } from "lucide-react";
import type { CommunityModerationPolicy, ModerationMode, ModerationPolicyAction, ModerationPolicyScope, ModerationPreviewInput, ModerationPreviewResult } from "@perfectly/contracts";
import { assembleModerationPrompt, moderationModes, moderationRuleLength, moderationRuleLimit, moderationSystemPrompt } from "@perfectly/contracts/moderation-policy";
import { AdminForm, AdminRead, AdminTabs, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { RejectedSubmissions, SensitiveWordsPanel } from "@/components/management/ModerationPolicyPanels";
import { DropdownSelect } from "@/components/DropdownSelect";
import { moderationApi } from "@/services/moderation";
import "./moderation-policy.css";

const scopes = [{ id: "CONTENT", label: "帖子与评论" }, { id: "CLOUD", label: "社区云盘" }] as const;
const stages = {
  words: { label: "词库检查", Icon: BookOpen },
  mode: { label: "审核方式", Icon: ShieldCheck },
  result: { label: "审核结果", Icon: CircleCheck },
};
type Stage = keyof typeof stages;
const modes: Record<ModerationMode, { label: string; hint: string }> = {
  MODEL: { label: "模型审核", hint: "按低、中、高风险分流" },
  PASS: { label: "不审核", hint: "通过词库后放行" },
  MANUAL: { label: "固定人工审核", hint: "通过词库后直接转人工" },
};
const actions: Record<ModerationPreviewResult["action"], string> = { PASS: "通过", REVIEW: "转人工审核", REJECT: "拦截提交", REVISE: "提示修改" };
const riskOptions = [{ value: "PASS", label: actions.PASS }, { value: "REVIEW", label: actions.REVIEW }];
const scopesInfo = {
  CONTENT: { name: "帖子审核", content: "帖子、评论和随内容提交的附件", summary: "帖子、评论及附件", sample: "周末去河边散步，欢迎一起参加。", input: "待提交文本" },
  CLOUD: { name: "云盘审核", content: "社区云盘的共享文件", summary: "社区共享文件", sample: "周末散步路线.pdf", input: "共享文件名" },
};
const wordTabs = [{ id: "words", label: "社区词条" }, { id: "blocked", label: "文本拦截记录" }] as const;

export function ModerationPolicyWorkspace({ id, showBlocked, onDirty, openQueue, openSections }: {
  id: number; showBlocked: boolean; onDirty: (dirty: boolean) => void;
  openQueue: (scope: ModerationPolicyScope) => void; openSections: () => void;
}) {
  const [scope, setScope] = useState<ModerationPolicyScope>("CONTENT");
  const [stage, setStage] = useState<Stage>("words");
  const [wordView, setWordView] = useState<"words" | "blocked">(showBlocked ? "blocked" : "words");
  const content = useAdminRead(signal => moderationApi.policy(id, "CONTENT", signal), [id]);
  const cloud = useAdminRead(signal => moderationApi.policy(id, "CLOUD", signal), [id]);
  const [drafts, setDrafts] = useState<Partial<Record<ModerationPolicyScope, CommunityModerationPolicy>>>({});
  const current = scope === "CONTENT" ? content : cloud;
  const mode = current.data?.mode;
  const info = scopesInfo[scope];
  const dirty = Boolean(drafts.CONTENT || drafts.CLOUD);
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  function edit(value?: CommunityModerationPolicy) {
    setDrafts(previous => ({ ...previous, [scope]: JSON.stringify(value) === JSON.stringify(current.data) ? undefined : value }));
  }

  return <div className="policy-workspace">
    <div className="policy-header"><p>设置{info.content}的审核流程。</p><AdminTabs tabs={scopes} selected={scope} onSelect={setScope} /></div>
    <section className="policy-flow" aria-label="审核流程">
      <div className="policy-switch">
        {(Object.keys(stages) as Stage[]).map(key => {
          const { label, Icon } = stages[key];
          return <button key={key} type="button" aria-pressed={stage === key} aria-controls={"policy-stage-" + key}
            onClick={() => setStage(key)}><Icon aria-hidden="true" size={16} />{label}</button>;
        })}
      </div>
      <details className="policy-guide">
        <summary>审核流程说明</summary>
        <p>{info.summary}先检查平台和社区词库，命中时按词条处理。未命中时{mode ? "按当前设置处理（" + modes[mode].label + "）" : "按已保存的策略处理"}。
          {scope === "CONTENT" && "分区强制人工审核时，原本可以放行的帖子仍需管理员批准。"}</p>
      </details>
    </section>
    <div className="policy-columns">
      <div className="policy-details">
        <section className="policy-surface" id="policy-stage-words" aria-label="词库检查" hidden={stage !== "words"}>
          <h3>词库检查</h3><p>帖子与云盘共用词库，保存后的词条用于后续提交。</p>
          <AdminTabs tabs={wordTabs} selected={wordView} onSelect={setWordView} />
          <div hidden={wordView !== "words"}><SensitiveWordsPanel scope={id} /></div>
          {wordView === "blocked" && <RejectedSubmissions communityId={id} />}
        </section>
        <section className="policy-surface" id="policy-stage-mode" aria-label={info.name} hidden={stage !== "mode"}>
          <h3>审核方式{drafts[scope] && <span className="policy-unsaved">未保存</span>}</h3>
          <p>词库未命中时使用。{info.name}单独保存。</p>
          <AdminRead result={current}>{saved => <PolicyEditor key={scope} title={info.name} draft={drafts[scope] ?? saved}
            changed={Boolean(drafts[scope])} edit={edit} save={async value => {
              current.setData(await moderationApi.savePolicy(id, scope, value));
              setDrafts(previous => ({ ...previous, [scope]: undefined }));
            }} />}</AdminRead>
        </section>
        <section className="policy-surface" id="policy-stage-result" aria-label="审核结果" hidden={stage !== "result"}>
          <h3>审核结果</h3>
          <dl className="policy-outcomes">
            <div><dt>通过</dt><dd>内容按对应的可见范围公开。</dd></div>
            <div><dt>等待人工审核</dt><dd>进入内容审核队列，通过后才公开。</dd></div>
            <div><dt>拦截或提示修改</dt><dd>终止提交，修改后可重新提交。</dd></div>
          </dl>
          <div className="management-actions"><button type="button" className="secondary-button" onClick={() => openQueue(scope)}>查看待审内容</button>
            {scope === "CONTENT" && <button type="button" className="text-button" onClick={openSections}>查看分区审核规则</button>}</div>
          {scope === "CONTENT" && <p>要求人工审核的分区会把放行的新帖送入待审队列。</p>}
        </section>
      </div>
      <AdminRead result={current}>{policy => <PolicySimulator key={scope} id={id} scope={scope} policy={policy} changed={!!drafts[scope]} />}</AdminRead>
    </div>
  </div>;
}

function PolicyEditor({ title, draft, changed, edit, save }: {
  title: string; draft: CommunityModerationPolicy; changed: boolean;
  edit: (value?: CommunityModerationPolicy) => void; save: (value: CommunityModerationPolicy) => Promise<void>;
}) {
  const ruleList = useRef<HTMLDivElement>(null);
  const updateRule = (index: number, value: Partial<CommunityModerationPolicy["rules"][number]>) => edit({
    ...draft, rules: draft.rules.map((rule, order) => index === order ? { ...rule, ...value } : rule),
  });
  return <AdminForm label={"保存" + title + "策略"} disabled={!changed} save={async () => {
    const rules = draft.rules.map(rule => ({ ...rule, text: rule.text.trim() }));
    if (draft.mode === "MODEL" && rules.some(rule => !rule.text)) throw new Error("请填写审核规则，或删除空规则");
    await save({ ...draft, rules: rules.filter(rule => Boolean(rule.text)) });
  }}>
    <div className="policy-modes management-wide" role="group" aria-label="词库通过后的审核方式">
      {moderationModes.map(mode => <label key={mode}>
        <input type="radio" name="moderation-mode" aria-label={modes[mode].label} checked={draft.mode === mode} onChange={() => edit({ ...draft, mode })} />
        <span><strong>{modes[mode].label}</strong><small>{modes[mode].hint}</small></span>
      </label>)}
    </div>
    {draft.mode === "MODEL" && <div className="policy-model management-wide">
      <div className="policy-part">
        <div className="policy-part-heading"><div><h4>自定义审核规则</h4><p>每条写清什么情况算命中，以及判为哪档风险。</p></div>
          <button type="button" className="secondary-button" disabled={draft.rules.length >= moderationRuleLimit} onClick={() => {
            edit({ ...draft, rules: [...draft.rules, { text: "", enabled: true }] });
            requestAnimationFrame(() => Array.from(ruleList.current?.querySelectorAll("textarea") ?? []).at(-1)?.focus());
          }}>新增规则</button></div>
        <div ref={ruleList} className="policy-rule-list">
          {draft.rules.map(({ text, enabled }, index) => <div className="policy-rule" key={index}>
            <div className="policy-part-heading"><label htmlFor={"moderation-rule-" + index}>规则 R{index + 1}</label>
              <div className="policy-rule-actions"><label><input type="checkbox" aria-label={"启用规则 R" + (index + 1)} checked={enabled}
                onChange={event => updateRule(index, { enabled: event.target.checked })} />启用</label>
                <button type="button" className="text-button" aria-label={"删除规则 R" + (index + 1)}
                  onClick={() => edit({ ...draft, rules: draft.rules.filter((_, order) => index !== order) })}>删除</button></div></div>
            <textarea className="text-input" id={"moderation-rule-" + index} value={text} maxLength={moderationRuleLength}
              placeholder="例如：冒充社区管理员索要转账，判为高风险。" onChange={event => updateRule(index, { text: event.target.value })} />
          </div>)}
          {!draft.rules.length && <p>暂无自定义规则，按固定系统提示词判断。</p>}
        </div>
        <details className="policy-prompt-preview"><summary>固定系统提示词</summary><pre>{moderationSystemPrompt}</pre></details>
        <details className="policy-prompt-preview"><summary>预览拼接后的提示词</summary><pre>{assembleModerationPrompt(draft.rules)}</pre></details>
      </div>
      <div className="policy-part"><div className="policy-part-heading"><h4>风险处置</h4></div>
        <RiskChoice label="低风险" value={draft.lowAction} change={lowAction => edit({ ...draft, lowAction })} />
        <RiskChoice label="中风险" value={draft.mediumAction ?? "REVIEW"} change={mediumAction => edit({ ...draft, mediumAction })} />
        <div className="policy-setting"><strong>高风险</strong><span>固定转人工</span></div>
        <RiskChoice label="模型失败且无拦截命中" value={draft.fallbackAction} change={fallbackAction => edit({ ...draft, fallbackAction })} fallback />
      </div>
    </div>}
    {changed && <button type="button" className="secondary-button" onClick={() => edit()}>撤销修改</button>}
  </AdminForm>;
}

function RiskChoice({ label, value, change, fallback }: {
  label: string; value: ModerationPolicyAction; change: (value: ModerationPolicyAction) => void; fallback?: boolean;
}) {
  return <div className="policy-setting"><strong>{label}</strong><DropdownSelect label={label} value={value}
    options={fallback ? [...riskOptions, { value: "REJECT", label: actions.REJECT }] : riskOptions} onChange={value => change(value as ModerationPolicyAction)} /></div>;
}

const causes: Record<ModerationPreviewResult["source"], string> = {
  WORD: "命中词库，按优先级最高的词条处理。", MODEL: "按所选的模拟风险和已保存的策略处理。", FAILURE: "按已保存的模型失败策略处理。",
  MANUAL: "词库通过后直接进入待审队列。", PASS: "词库通过后放行。", SECTION: "该分区要求人工审核。",
};
function PolicySimulator({ id, scope, policy, changed }: { changed: boolean; id: number; scope: ModerationPolicyScope; policy: CommunityModerationPolicy }) {
  const [text, setText] = useState("");
  const [modelResult, setModelResult] = useState<ModerationPreviewInput["modelResult"]>("MEDIUM");
  const [sectionReview, setSectionReview] = useState(false);
  const [result, setResult] = useState<ModerationPreviewResult>();
  const write = useAdminWrite();
  const info = scopesInfo[scope];
  useEffect(() => setResult(undefined), [policy]);
  return <section className="policy-surface policy-simulator" aria-label="模拟提交">
    <h3>模拟提交</h3><p>只检查已生效的策略，不调用模型。</p>
    <form onSubmit={event => {
      event.preventDefault();
      setResult(undefined);
      void write.run(async () => setResult(await moderationApi.preview(id, scope, { text, modelResult, sectionReview })));
    }}>
      <fieldset disabled={write.pending}>
        <label className="management-field">{info.input}<textarea className="text-input" value={text} required maxLength={1000}
          onChange={event => { setText(event.target.value); setResult(undefined); }} /></label>
        <button type="button" className="text-button" onClick={() => { setText(info.sample); setResult(undefined); }}>填入示例</button>
        {policy.mode === "MODEL" && <label className="management-field">模拟模型返回<DropdownSelect label="模拟模型返回" value={modelResult ?? "MEDIUM"}
          options={[{ value: "LOW", label: "低风险" }, { value: "MEDIUM", label: "中风险" }, { value: "HIGH", label: "高风险" }, { value: "FAILURE", label: "调用失败" }]}
          onChange={value => { setModelResult(value as ModerationPreviewInput["modelResult"]); setResult(undefined); }} /></label>}
        {scope === "CONTENT" && <label><input type="checkbox" checked={sectionReview}
          onChange={event => { setSectionReview(event.target.checked); setResult(undefined); }} />模拟分区要求人工审核</label>}
        <small className="policy-basis" data-changed={changed}>试跑依据 · {modes[policy.mode].label}{changed && "（不含未保存的修改）"}</small>
        <button type="submit" className="primary-button" disabled={!text.trim()}>{write.pending ? "正在试跑" : "试跑审核"}</button>
      </fieldset>
      {write.error && <p className="form-error" role="alert">{write.error}</p>}
      {result && <div className="policy-trial-result" role="status"><strong>{actions[result.action]}</strong><p>{causes[result.source]}</p>
        {!!result.wordHits && <small>命中 {result.wordHits} 条词库规则</small>}</div>}
    </form>
  </section>;
}
