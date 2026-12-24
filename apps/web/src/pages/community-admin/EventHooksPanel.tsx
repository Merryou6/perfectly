import { DropdownSelect } from "@/components/DropdownSelect";
import { useRef, useState } from "react";
import type { EventHook, HookEventDefinition, HookInput, HookIssue, HookLog, HookRunStatus, HookSample } from "@perfectly/contracts";
import { AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { HookAssist } from "@/components/HookAssist";
import { eventHooksApi } from "@/services/event-hooks";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";
import "./event-hooks.css";

const operationHelp = {
  log: "log 文本 · 记录一条日志",
  notify: "notify 文本 · 通知当前事件用户",
  allow: "allow · 返回允许",
  deny: "deny 原因 · 拒绝访问",
};
const statusNames: Record<HookRunStatus, string> = { SUCCESS: "成功", INVALID: "校验失败", FAILED: "调用失败", TIMEOUT: "超时" };

export function EventHooksPanel({ id }: { id: number }) {
  const result = useAdminRead(async (signal) => {
    const [events, hooks] = await Promise.all([eventHooksApi.events(id, signal), eventHooksApi.list(id, signal)]);
    return { events, hooks };
  }, [id]);
  return <AdminRead result={result}>{({ events, hooks }) => <HookWorkspace id={id} events={events} hooks={hooks}
    update={(next) => result.setData({ events, hooks: next })} />}</AdminRead>;
}

function HookWorkspace({ id, events, hooks, update }: {
  id: number;
  events: HookEventDefinition[];
  hooks: EventHook[];
  update: (hooks: EventHook[]) => void;
}) {
  const [editing, setEditing] = useState<number | null>();
  const [newDraft, setNewDraft] = useState(0);
  const [editorPending, setEditorPending] = useState(false);
  const [logRevision, setLogRevision] = useState(0);
  const hook = hooks.find((item) => item.id === editing);
  return <div className="hook-workspace">
    <section aria-label="回调列表">
      <div className="management-actions">
        <h3>回调列表</h3>
        <button type="button" className="secondary-button" disabled={editorPending} onClick={() => {
          setEditing(null);
          setNewDraft((revision) => revision + 1);
        }}>新建回调</button>
      </div>
      {hooks.length === 0 && <p>当前社区还没有回调。</p>}
      <ul className="hook-list">
        {hooks.map((item) => <li key={item.id}>
          <button type="button" className="text-button" aria-pressed={editing === item.id} disabled={editorPending} onClick={() => setEditing(item.id)}>{item.name}</button>
          <span>{events.find(({ type }) => type === item.eventType)?.label} · v{item.version} · {item.enabled ? "已启用" : "已停用"}</span>
        </li>)}
      </ul>
    </section>
    {editing === undefined ? <p className="admin-hint">选择回调编辑脚本，或新建回调后试运行。启用后才会处理社区事件。</p> :
    <HookEditor key={hook?.id ?? `new-${newDraft}`} id={id} events={events} hook={hook}
      onPending={setEditorPending} onTest={() => setLogRevision((value) => value + 1)}
      onSaved={(value) => {
        update(hook ? hooks.map((item) => item.id === value.id ? value : item) : [...hooks, value]);
        setEditing(value.id);
      }}
      onDeleted={() => {
        update(hooks.filter((item) => item.id !== hook?.id));
        setEditing(undefined);
      }} />}
    <HookLogs id={id} hooks={hooks} revision={logRevision} />
  </div>;
}

function HookEditor({ id, hook, events, onSaved, onDeleted, onTest, onPending }: {
  id: number;
  hook?: EventHook;
  events: HookEventDefinition[];
  onSaved: (hook: EventHook) => void;
  onDeleted: () => void;
  onTest: () => void;
  onPending: (pending: boolean) => void;
}) {
  const initial: HookInput = hook ?? { name: "", script: "", timeoutMs: 3000, eventType: events[0].type };
  const [input, setInput] = useState<HookInput>(() => ({
    name: initial.name, script: initial.script, timeoutMs: initial.timeoutMs, eventType: initial.eventType,
  }));
  const definition = events.find(({ type }) => input.eventType === type) ?? events[0];
  const [sample, setSample] = useState(() => JSON.stringify(definition.sample, null, 2));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [issues, setIssues] = useState<HookIssue[]>([]);
  const [tested, setTested] = useState<HookLog>();
  const editor = useRef<HTMLTextAreaElement>(null);
  const working = useRef(false);
  const hasChanges = !hook || input.name !== hook.name || input.eventType !== hook.eventType ||
    input.script !== hook.script || input.timeoutMs !== hook.timeoutMs;

  function change(patch: Partial<HookInput>) {
    setInput({ ...input, ...patch });
    setIssues([]);
    setTested(undefined);
    setError("");
    setStatus("");
  }

  function focusLine(line: number) {
    const start = input.script.split("\n").slice(0, line - 1).reduce((length, row) => length + row.length + 1, 0);
    editor.current?.focus();
    editor.current?.setSelectionRange(start, input.script.indexOf("\n", start) < 0
      ? input.script.length : input.script.indexOf("\n", start));
  }

  async function run(operation: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setPending(true);
    onPending(true);
    setError("");
    setStatus("");
    try { await operation(); }
    catch (err) { setError(err instanceof Error ? err.message : "回调操作失败"); }
    finally { working.current = false; setPending(false); onPending(false); }
  }

  const check = async () => {
    const errors = await eventHooksApi.validate(id, input);
    setIssues(errors);
    return !errors.length;
  };

  return <section className="hook-editor" aria-label="回调编辑器">
    <h3>{hook ? `编辑回调 · v${hook.version} · ${hook.enabled ? "已启用" : "已停用"}` : "新建回调"}</h3>
    <fieldset disabled={pending}>
      <div className="management-actions">
        <label className="management-field">回调名称
          <input className="text-input" maxLength={60} value={input.name} onChange={(event) => change({ name: event.target.value })} />
        </label>
        <label className="management-field">事件类型
          <DropdownSelect
            label="事件类型"
            value={definition.type}
            options={events.map((event) => ({ value: event.type, label: event.label }))}
            onChange={(nextValue) => {
            const next = events.find(({ type }) => type === nextValue);
            if (!next) return;
            change({ eventType: next.type });
            setSample(JSON.stringify(next.sample, null, 2));
          }}
          />
        </label>
        <label className="management-field">超时（ms）
          <input className="text-input" type="number" min={1} max={3000} value={input.timeoutMs}
            onChange={(event) => change({ timeoutMs: Number(event.target.value) })} />
        </label>
      </div>
      <details className="hook-reference">
        <summary>事件、只读参数与操作</summary>
        <ul>{events.map((event) => <li key={event.type}><strong>{event.label}</strong> · {event.timing}</li>)}</ul>
        <p>当前事件参数</p>
        <ul>{definition.fields.map((field) => <li key={field}><code>{field}</code></li>)}</ul>
        <p>每行一条指令，可用 <code>{`{{${definition.fields[0]}}}`}</code> 读取字段。
          {definition.blocking && <>条件示例 <code>if post.id = 25: deny 暂停开放</code></>}</p>
        <ul>{definition.operations.map((operation) => <li key={operation}><code>{operationHelp[operation]}</code></li>)}</ul>
      </details>
      <label className="management-field">回调脚本
        <textarea className="text-area hook-code" rows={6} maxLength={4000} ref={editor} value={input.script}
          onChange={(event) => change({ script: event.target.value })} />
      </label>
      <HookAssist key={definition.type} communityId={id} target={{ kind: "hook", eventType: definition.type }}
        onUse={(draft) => { if (draft.kind === "hook") change({ script: draft.script }); }} />
      <label className="management-field">模拟事件数据
        <textarea className="text-area hook-code" rows={7} maxLength={8000} value={sample}
          onChange={(event) => { setSample(event.target.value); setTested(undefined); }} />
      </label>
      <div className="management-actions">
        <button type="button" className="secondary-button" onClick={() => setSample(JSON.stringify(definition.sample, null, 2))}>恢复示例</button>
        <button type="button" className="secondary-button" onClick={() => void run(async () => {
          if (await check()) setStatus("脚本校验通过");
        })}>校验脚本</button>
        <button type="button" className="secondary-button" onClick={() => void run(async () => {
          let parsed: HookSample;
          try { parsed = JSON.parse(sample) as HookSample; }
          catch { throw new Error("模拟事件需要有效的 JSON"); }
          const result = await eventHooksApi.test(id, { ...input, name: input.name.trim() || "未保存回调" }, parsed, hook?.id);
          setTested(result);
          setIssues(result.issues);
          onTest();
        })}>试运行</button>
        <button type="button" className="primary-button" disabled={!hasChanges || !input.name.trim() || !input.script.trim()}
          onClick={() => void run(async () => {
            if (!await check()) return;
            onSaved(await eventHooksApi.save(id, input, hook));
            setStatus("回调已保存");
          })}>保存回调</button>
        {hook && <button type="button" className="secondary-button" disabled={!hook.enabled && hasChanges}
          onClick={() => void run(async () => {
            if (!hook.enabled) {
              const confirmed = await confirmAction({ title: "启用此回调", content: `启用 v${hook.version} 后将处理本社区的匹配事件。`, confirmText: "确认启用" });
              if (!confirmed) return;
            }
            onSaved(await eventHooksApi.setEnabled(id, hook, !hook.enabled));
            setStatus(hook.enabled ? "回调已停用" : "回调已启用");
          })}>{hook.enabled ? "停用回调" : "启用回调"}</button>}
        {hook && <button type="button" className="text-button" disabled={hook.enabled} onClick={() => void run(async () => {
          const confirmed = await confirmAction({ title: "删除回调", content: "执行日志会保留。", confirmText: "确认删除" });
          if (!confirmed) return;
          await eventHooksApi.remove(id, hook);
          onDeleted();
        })}>删除回调</button>}
      </div>
    </fieldset>
    {pending && <p role="status">正在处理回调</p>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {status && <p role="status">{status}</p>}
    {issues.length > 0 && <ul role="alert" className="form-error">
      {issues.map((issue, index) => <li key={`${issue.line}:${index}`}>
        <button type="button" className="text-button" onClick={() => focusLine(issue.line)}>第 {issue.line} 行</button>
        {" · "}{issue.code} · {issue.message}
      </li>)}
    </ul>}
    {tested && <section aria-label="试运行结果"><h4>试运行结果</h4><RunResult entry={tested} /></section>}
  </section>;
}

function RunResult({ entry }: { entry: HookLog }) {
  return <>
    <p>{statusNames[entry.status]} · {entry.durationMs} ms
      {entry.decision && <> · {entry.decision === "ALLOW" ? "允许访问" : "拒绝访问"}</>}</p>
    {entry.message && <p>{entry.message}</p>}
    {entry.issues.map((issue, index) => <p key={index}>第 {issue.line} 行 · {issue.code} · {issue.message}</p>)}
    {entry.output.length > 0 && <pre>{entry.output.join("\n")}</pre>}
  </>;
}

function HookLogs({ id, hooks, revision }: { id: number; hooks: EventHook[]; revision: number }) {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<HookRunStatus | "">("");
  const [hookId, setHookId] = useState<number>();
  const logs = useAdminRead((signal) => eventHooksApi.logs(id, page, status, hookId, signal), [id, page, status, hookId, revision]);
  return <section aria-label="回调日志" className="hook-editor">
    <h3>回调日志</h3>
    <div className="management-actions">
      <label className="management-field">日志状态
        <DropdownSelect
          label="日志状态"
          value={status}
          options={[
            { value: "", label: "全部状态" },
            ...(Object.entries(statusNames).map(([code, label]) => ({ value: code, label }))),
          ]}
          onChange={(nextValue) => {
          setStatus(nextValue as HookRunStatus | ""); setPage(1);
        }}
        />
      </label>
      <label className="management-field">日志回调
        <DropdownSelect
          label="日志回调"
          value={hookId ?? ""}
          options={[
            { value: "", label: "全部回调" },
            ...(hookId && !hooks.some(({ id }) => id === hookId) ? [{ value: hookId, label: `已删除回调 ${hookId}` }] : []),
            ...(hooks.map((hook) => ({ value: hook.id, label: hook.name }))),
          ]}
          onChange={(nextValue) => {
          setHookId(Number(nextValue) || undefined); setPage(1);
        }}
        />
      </label>
      <button type="button" className="secondary-button" onClick={logs.retry}>刷新日志</button>
    </div>
    <AdminRead result={logs}>{(result) => <>
      {result.items.length ? <ul className="hook-list">{result.items.map((entry) =>
        <li key={entry.id}><details>
          <summary>{entry.hookName} · {entry.source === "TEST" ? "试运行" : "业务事件"} · {statusNames[entry.status]} · {fullDate(entry.occurredAt)}</summary>
          <p>{entry.eventType} · 事件 ID {entry.eventId}{entry.version ? ` · v${entry.version}` : ""}</p>
          <RunResult entry={entry} />
        </details></li>)}</ul> : <p>暂无符合条件的记录。</p>}
      {(page > 1 || result.total > result.pageSize) && <nav aria-label="回调日志分页" className="management-actions">
        <button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} 页</span>
        <button type="button" className="secondary-button" disabled={page * result.pageSize >= result.total}
          onClick={() => setPage(page + 1)}>下一页</button>
      </nav>}
    </>}</AdminRead>
  </section>;
}
