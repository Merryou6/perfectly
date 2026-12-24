import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import { confirmAction } from "@/services/navigation";
import { AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { liveHooks, type LiveHook, type LiveHookEvent } from "@/services/live-hooks";

const eventLabels: Record<string, string> = {
  USER_ONLINE: "用户上线", BEFORE_POST_VIEW: "打开帖子详情前", AFTER_POST_VIEW: "看帖后",
  AFTER_POST_PUBLISH: "发表帖子后", AFTER_COMMENT: "发表评论后",
};
const format = (value: unknown) => JSON.stringify(value, null, 2);
function template(event: string) {
  return format({ when: [], actions: [{ type: event === "BEFORE_POST_VIEW" ? "DENY" : "ANNOUNCE", text: "请填写内容" }] });
}
function json(text: string, field: string): unknown {
  try { return JSON.parse(text); } catch { throw new Error(`${field}不是有效的 JSON`); }
}

export function LiveEventHooksPanel({ id }: { id: number }) {
  const list = useAdminRead((signal) => liveHooks.list(id, signal), [id]);
  const events = useAdminRead(liveHooks.events, []);
  const [selected, select] = useState<number | null>();
  const [editKey, remount] = useState(0);
  const save = (hook: LiveHook) => {
    list.setData([...(list.data ?? []).filter(({ id }) => id !== hook.id), hook].sort((a, b) => a.id - b.id));
    select(hook.id);
  };
  return <AdminRead result={list}>{(hooks) => <AdminRead result={events}>{(definitions) => <>
    <div className="hook-workspace">
      <section aria-label="回调列表">
        <div className="management-actions"><h3>回调列表</h3>
          <button className="secondary-button" onClick={() => select(null)}>新建回调</button>
        </div>
        {!hooks.length && <p>当前社区还没有回调。</p>}
        <ul className="hook-list">{hooks.map(hook => <li key={hook.id}>
          <button className="text-button" aria-pressed={selected === hook.id} onClick={() => select(hook.id)}>{hook.name}</button>
          <span>{eventLabels[hook.event] ?? hook.event} · {hook.deletedAt ? "已删除" : hook.enabled ? "已启用" : "已停用"}</span>
        </li>)}</ul>
      </section>
      {selected === undefined ? <p className="admin-hint">选择回调查看规则和执行日志。新建后可先试运行，启用后才会处理社区事件。</p> :
      <HookEditor key={`${selected ?? "new"}:${editKey}`} id={id} events={definitions}
      hook={hooks.find((hook) => hook.id === selected)} onSave={save} onReload={() => { list.retry(); remount((n) => n + 1); }} />}
    </div>
  </>}</AdminRead>}</AdminRead>;
}

function HookEditor({ id, events, hook, onSave, onReload }: {
  id: number; events: LiveHookEvent[]; hook?: LiveHook; onSave: (hook: LiveHook) => void; onReload: () => void;
}) {
  const initial = hook?.event ?? "AFTER_POST_PUBLISH";
  const [name, setName] = useState(hook?.name ?? "");
  const [event, setEvent] = useState(initial);
  const [source, setSource] = useState(hook ? format(hook.program) : template(initial));
  const [sample, setSample] = useState("{}");
  const [prompt, setPrompt] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [pending, setPending] = useState(false);
  const [recheck, setRecheck] = useState(0);
  const archived = Boolean(hook?.deletedAt);
  const dirty = !hook || hook.name !== name.trim() || hook.event !== event || format(hook.program) !== source;
  const definition = events.find((item) => item.event === event);
  const run = async (operation: () => Promise<void>) => {
    setPending(true); setStatus(""); setError(""); setResult("");
    try { await operation(); } catch (e) { setError(e instanceof Error ? e.message : "回调操作失败"); }
    finally { setPending(false); }
  };
  return <div className="hook-editor live-hook-editor">
    <h3>{hook ? hook.name : "新建回调"}</h3>
    <fieldset disabled={pending || archived}>
      <label className="management-field">回调名称<input className="text-input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label className="management-field">触发事件
        <DropdownSelect
          label="触发事件"
          value={event}
          options={events.map(({ event }) => ({ value: event, label: eventLabels[event] ?? event }))}
          onChange={(nextValue) => {
          if (source === template(event)) setSource(template(nextValue));
          setEvent(nextValue);
        }}
        />
      </label>
      <div className="hook-reference management-wide">
        <p>{definition?.description} 可用动作有{definition?.actions.join("、")}。</p>
        <details><summary>查看条件字段和类型</summary>
          <ul>{definition?.fields.map(field => <li key={field}><code>{field}</code> {definition.fieldTypes?.[field]}</li>)}</ul>
        </details>
      </div>
      <div className="management-field management-wide"><label htmlFor="live-hook-rule">回调规则（JSON）</label><textarea id="live-hook-rule" className="text-input" rows={9} value={source} onChange={(e) => setSource(e.target.value)} /></div>
      <div className="management-field management-wide"><label htmlFor="live-hook-sample">试运行样例（JSON）</label><textarea id="live-hook-sample" className="text-input" rows={3} value={sample} onChange={(e) => setSample(e.target.value)} /></div>
      <div className="management-actions management-wide">
        <button className="secondary-button" type="button" onClick={() => void run(async () => {
          const context = json(sample, "样例");
          const preview = hook && !dirty ? await liveHooks.test(hook.id, context)
            : await liveHooks.preview(id, event, json(source, "规则"), context);
          setStatus(preview.matched ? "试运行匹配，未执行实际动作" : "试运行未命中");
          setResult(format(preview.actions)); setRecheck((n) => n + 1);
        })}>试运行</button>
        <button className="primary-button" type="button" disabled={!name.trim() || !dirty} onClick={() => void run(async () => {
          const updated = await liveHooks.save(id, { name: name.trim(), event, program: json(source, "规则") }, hook);
          setSource(format(updated.program)); onSave(updated); setStatus("已保存；新规则默认停用");
        })}>保存回调</button>
        {hook && <button className="secondary-button" type="button" disabled={dirty} onClick={() => void run(async () => {
          if (!hook.enabled && !await confirmAction({ title: "启用此回调", content: event === "BEFORE_POST_VIEW"
            ? "拒绝仅影响详情接口，不会隐藏列表、搜索结果或已公开的关联内容。"
            : "启用后会处理本社区匹配的真实事件。", confirmText: "确认启用" })) return;
          onSave(await liveHooks.toggle(hook)); setStatus(hook.enabled ? "已停用" : "已启用");
        })}>{hook.enabled ? "停用回调" : "启用回调"}</button>}
        {hook && <button className="secondary-button" type="button" disabled={hook.enabled} onClick={() => void run(async () => {
          if (!await confirmAction({ title: "删除此回调", content: "规则将不能再启用，执行日志会保留。", confirmText: "确认删除" })) return;
          await liveHooks.remove(hook); onSave({ ...hook, deletedAt: new Date().toISOString() }); setStatus("已删除，日志仍可查看");
        })}>删除回调</button>}
      </div>
      <details className="management-wide"><summary>用自然语言起草规则</summary>
        <label className="management-field">描述规则<textarea className="text-input" rows={3} maxLength={500} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
        <button type="button" className="secondary-button" disabled={!prompt.trim()} onClick={() => void run(async () => {
          const draft = await liveHooks.generate(id, event, prompt.trim());
          setStatus([draft.summary, ...draft.unsupported].join("；"));
          if (draft.program) setSource(format(draft.program));
        })}>生成草稿</button>
      </details>
    </fieldset>
    {status && <p role="status">{status}</p>}
    {error && <p role="alert">{error} <button type="button" className="secondary-button" onClick={onReload}>重新读取</button></p>}
    {result && <pre className="hook-output">{result}</pre>}
    {hook && <RunHistory id={hook.id} recheck={recheck} />}
  </div>;
}

function RunHistory({ id, recheck }: { id: number; recheck: number }) {
  const [page, setPage] = useState(1);
  const runs = useAdminRead((signal) => liveHooks.runs(id, page, signal), [id, page, recheck]);
  return <section aria-label="执行日志"><h3>执行日志</h3>
    <button className="secondary-button" type="button" onClick={() => runs.retry()}>刷新日志</button>
    <AdminRead result={runs}>{({ items, total, pageSize }) => <>
      {items.length ? <ul>{items.map((item) => <li key={item.id}><details>
        <summary>{item.test ? "试运行" : "真实触发"} · {item.success ? "成功" : "失败"} · {new Date(item.createdAt).toLocaleString("zh-CN")}</summary>
        <pre className="hook-output">{format(item.info)}</pre>
      </details></li>)}</ul> : <p>暂无日志</p>}
      {total > pageSize && <>
      <button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
      <button type="button" className="secondary-button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>下一页</button></>}
    </>}</AdminRead>
  </section>;
}
