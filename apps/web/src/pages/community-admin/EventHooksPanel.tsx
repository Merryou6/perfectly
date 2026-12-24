import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { EventHook, HookEventDefinition, GeneratedScript, HookRunStatus } from "@perfectly/contracts";
import { DropdownSelect } from "@/components/DropdownSelect";
import { AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { eventHooksApi as api } from "@/services/event-hooks";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";
import "./event-hooks.css";

const HookCode = lazy(() => import("./HookCode"));
const statusLabels: Record<HookRunStatus, string> = { SUCCESS: "成功", DENIED: "已拦截", ERROR: "失败", TIMEOUT: "超时" };

export function EventHooksPanel({ id, onDirty }: { id: number; onDirty: (dirty: boolean) => void }) {
  const result = useAdminRead(async signal => {
    const [events, hooks] = await Promise.all([api.events(signal), api.list(id, signal)]);
    return { events, hooks };
  }, [id]);
  const [selected, select] = useState<number>();
  const [search, filter] = useState("");
  const [pending, busy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const start = useRef<HTMLButtonElement>(null);
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty]);
  async function choose(id: number) {
    if (id === selected) return;
    if (dirty && !await confirmAction({ title: "放弃未保存的修改？", content: "切换回调后，本次修改将丢失。" })) return;
    setDirty(false); setStatus(""); select(id);
  }
  return <AdminRead result={result}>{({ events, hooks }) => {
    const hook = hooks.find(row => row.id === selected);
    const label = (row: EventHook) => events.find(item => item.event === row.event)?.label ?? row.event;
    const rows = hooks.filter(row => (row.name + label(row)).toLowerCase().includes(search.trim().toLowerCase()));
    return <div className="hook-workspace">
      <section aria-label="回调列表">
        <div className="management-actions"><h3>回调列表</h3>
          <button type="button" className="secondary-button" ref={start} disabled={pending || selected === 0} onClick={() => void choose(0)}>新建回调</button>
        </div>
        {hooks.length > 0 && <input className="text-input hook-filter" aria-label="查找回调" placeholder="名称或事件" value={search} onChange={e => filter(e.target.value)} />}
        {!rows.length && <p className="admin-hint">{hooks.length ? "没有找到匹配的回调" : "还没有回调"}</p>}
        <ul className="hook-list">{rows.map(row => <li key={row.id}>
          <button className="text-button" type="button" disabled={pending} aria-pressed={row.id === selected} onClick={() => void choose(row.id)}>{row.name}</button>
          <span>{label(row)} · {row.enabled ? "第" + hooks.filter(h => h.event === row.event && h.enabled && h.id <= row.id).length + "个执行" : "已停用"}</span>
        </li>)}</ul>
      </section>
      {selected === undefined ? <p className="admin-hint" role="status">{status || "选择一个回调查看脚本和运行日志。新建回调保存后，需要单独启用。"}</p> :
        <Editor key={selected} id={id} events={events} hook={hook} pending={pending} busy={busy} setDirty={setDirty} status={status}
          setStatus={setStatus} save={row => {
            result.setData({ events, hooks: row ? (hook ? hooks.map(h => h.id === row.id ? row : h) : [...hooks, row]) : hooks.filter(h => h !== hook) });
            select(row?.id); filter("");
            // 启停只更新已保存的版本，编辑器仍可能有未提交的改动。
            if (!row) {
              setDirty(false);
              requestAnimationFrame(() => start.current?.focus());
            }
          }} />}
    </div>;
  }}</AdminRead>;
}

function Editor({ id, events, hook, pending, busy, setDirty, save, status, setStatus }: {
  id: number; events: HookEventDefinition[]; hook?: EventHook; pending: boolean; busy: (value: boolean) => void;
  setDirty: (value: boolean) => void; save: (value?: EventHook) => void; status: string; setStatus: (value: string) => void;
}) {
  const [name, setName] = useState(hook?.name ?? "");
  const [event, setEvent] = useState(hook?.event ?? events[0].event);
  const definition = events.find(item => item.event === event)!;
  const [script, setScript] = useState(hook?.script ?? definition.example);
  const [prompt, setPrompt] = useState("");
  const [draft, setDraft] = useState<GeneratedScript>();
  const [error, setError] = useState("");
  const dirty = hook ? hook.name !== name || hook.event !== event || hook.script !== script : Boolean(name || script !== definition.example);
  useEffect(() => setDirty(dirty), [dirty]);
  const run = async (action: () => Promise<void>) => {
    setError(""); setStatus(""); busy(true);
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : "操作失败，请重试"); }
    finally { busy(false); }
  };
  return <section className="hook-editor live-hook-editor" aria-label="回调编辑器">
    <div className="management-actions"><h3>{hook?.name ?? "新建回调"}</h3>
      {hook && <span>版本 {hook.version} · {hook.enabled ? "已启用" : "已停用"}</span>}
    </div>
    <fieldset disabled={pending}>
      <label className="management-field">回调名称<input className="text-input" maxLength={40} value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="management-field">触发事件<DropdownSelect label="触发事件" value={event}
        options={events.map(item => ({ value: item.event, label: item.label }))} onChange={value => {
          if (!hook && script === definition.example) setScript(events.find(item => item.event === value)!.example);
          setEvent(value); setDraft(undefined); setError(""); setStatus("");
        }} /></label>
      <div className="management-wide hook-reference"><p>{definition.timing}。{definition.blocking ? "返回false可拦截操作。脚本异常也会阻止本次操作。" : "脚本异常时撤回本条修改，其他回调继续执行。"}</p>
        <details><summary>事件参数和方法</summary>
          <dl>{Object.entries(definition.parameters).map(([param, attrs]) => <div key={param}><dt>{param}</dt><dd>{attrs}</dd></div>)}</dl>
          {definition.methods.map(method => <code key={method}>{method}</code>)}
          <p>{event === "AFTER_MEMBER_LEAVE" ? "离会成员的字段仅可读取。" : "仅可修改允许回调编辑的成员字段。赋值null可恢复默认值。"}</p>
        </details>
      </div>
      <div className="management-field management-wide">回调脚本
        <Suspense fallback={<p>正在加载编辑器</p>}><HookCode definition={definition} value={script} change={value => {
          setScript(value); setError(""); setStatus("");
        }} error={error} /></Suspense>
      </div>
      <details className="management-wide hook-assist"><summary>用AI生成脚本</summary>
        <label className="field-label">描述希望执行的操作<textarea className="text-input" maxLength={500} value={prompt} onChange={e => setPrompt(e.target.value)} /></label>
        <button className="secondary-button" disabled={!prompt.trim()} onClick={() => void run(async () => {
          setDraft(undefined); setDraft(await api.generate(id, event, prompt.trim()));
        })}>生成候选脚本</button>
        {draft && <><p>{draft.summary}</p>{draft.unsupported.map(item => <p key={item}>{item}</p>)}
          {draft.script && <><pre>{draft.script}</pre><button className="secondary-button" onClick={async () => {
            if (script && !await confirmAction({ title: "替换现有脚本？", content: "替换后仍需手动保存。" })) return;
            setScript(draft.script!); setDraft(undefined);
          }}>填入编辑器</button></>}
          <button type="button" className="text-button" onClick={() => setDraft(undefined)}>放弃候选</button></>}
      </details>
      <div className="management-actions management-wide">
        <button className="primary-button" disabled={!name.trim() || !script.trim() || !dirty} onClick={() => void run(async () => {
          const row = await api.save(id, { name: name.trim(), event, script }, hook);
          save(row); setName(row.name); setStatus(row.enabled ? "已保存并生效" : "已保存，当前未启用");
        })}>保存回调</button>
        {hook && <button className="secondary-button" disabled={!hook.enabled && dirty} onClick={() => void run(async () => {
          if (!hook.enabled && !await confirmAction({
            title: "启用此回调？", content: `下次触发「${definition.label}」时，将执行「${hook.name}」已保存的脚本。`,
          })) return;
          save(await api.toggle(hook)); setStatus(hook.enabled ? "回调已停用" : "回调已启用");
        })}>{hook.enabled ? "停用回调" : "启用回调"}</button>}
        {hook && !hook.enabled && <button className="text-button" onClick={() => void run(async () => {
          if (!await confirmAction({ title: "删除回调？", content: `删除「${hook.name}」后将保留历史日志。${dirty ? "未保存的修改将丢失。" : ""}` })) return;
          await api.remove(hook); setStatus("回调已删除"); save();
        })}>删除回调</button>}
      </div>
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <p role="status">{pending ? "正在处理" : dirty ? "有未保存的修改" : status}</p>
    {hook && <Logs id={hook.id} />}
  </section>;
}

function Logs({ id }: { id: number }) {
  const [page, setPage] = useState(1);
  const result = useAdminRead(signal => api.runs(id, page, signal), [id, page]);
  return <section aria-label="运行日志"><div className="management-actions"><h4>运行日志</h4><button className="text-button" onClick={result.retry}>刷新日志</button></div>
    <AdminRead result={result}>{data => <>{!data.total && <p className="admin-hint">暂无运行记录</p>}
      {data.items.map(({ id, createdAt, info }) => <details className="hook-run" key={id}>
        <summary>{fullDate(createdAt)} · {statusLabels[info.status]} · {info.durationMs}ms</summary>
        <p>成员 {info.userId} · 版本 {info.version} · {info.event}</p>
        {info.error && <p>{info.line ? "第" + info.line + "行第" + info.column + "列，" : ""}{info.error}</p>}
        {info.logs.length > 0 && <pre>{info.logs.join("\n")}</pre>}
      </details>)}
      {data.total > data.pageSize && <AdminPager result={data} onPage={setPage} />}
    </>}</AdminRead>
  </section>;
}
