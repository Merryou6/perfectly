import { useEffect, useRef, useState, type FormEvent, type PropsWithChildren, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { ManagementRecord, PageResult, PaginationQuery } from "@perfectly/contracts";
import { backOrHome } from "@/services/navigation";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { fullDate } from "@/utils/date";
import "./management.css";

export function confirmDiscard(): Promise<boolean> {
  const dialog = document.createElement("dialog");
  dialog.className = "admin-discard";
  const activePages = typeof document.querySelectorAll === "function"
    ? document.querySelectorAll(".taro_router > .taro_page.taro_page_show")
    : [];
  const scope: ParentNode = activePages.length > 0 ? activePages[activePages.length - 1]! : document;
  if (scope.querySelector('.admin-shell[data-admin-mode="dark"]')) {
    dialog.dataset.darkPortal = "1";
  }
  const title = document.createElement("h3");
  title.textContent = "放弃未保存的更改？";
  dialog.setAttribute("aria-label", title.textContent);
  const hint = document.createElement("p");
  hint.textContent = "离开后需要重新填写。";
  const actions = document.createElement("div");
  const keep = document.createElement("button");
  keep.className = "primary-button";
  keep.textContent = "继续编辑";
  keep.autofocus = true;
  keep.onclick = () => dialog.close();
  const discard = document.createElement("button");
  discard.className = "text-button";
  discard.textContent = "放弃更改";
  discard.onclick = () => dialog.close("discard");
  actions.append(keep, discard);
  dialog.append(title, hint, actions);
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === "discard");
    };
    dialog.showModal();
  });
}

export function ManagementFrame({ title, children }: PropsWithChildren<{ title: string }>) {
  return <PageFrame><main className="management">
    <header className="management-header">
      <button type="button" className="icon-button" aria-label="返回" onClick={backOrHome}><ArrowLeft size={18} /></button>
      <h1>{title}</h1>
    </header>
    {children}
  </main></PageFrame>;
}

export function useAdminRead<T>(read: (signal: AbortSignal) => Promise<T>, dependencies: readonly unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void read(controller.signal).then((value) => {
      if (!controller.signal.aborted) setData(value);
    }, (err: Error) => {
      if (!controller.signal.aborted) {
        setData(undefined);
        setError(err.message);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [...dependencies, attempt]);
  return { data, setData, error, loading, retry: () => setAttempt((value) => value + 1) };
}

export function AdminRead<T>({ result, children }: {
  result: ReturnType<typeof useAdminRead<T>>;
  children: (value: T) => ReactNode;
}) {
  if (result.loading) return <PageState kind="loading" message="正在加载" />;
  if (result.error) return <PageState kind="error" title="无法读取管理数据" message={result.error} retry={result.retry} />;
  return result.data === undefined ? null : <>{children(result.data)}</>;
}

export function useAdminWrite() {
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const run = async (write: () => Promise<void | false>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setError("");
    setSaved(false);
    try {
      const result = await write();
      setSaved(result !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };
  return { pending, error, saved, run, clearError: () => setError("") };
}

export function AdminForm({ label, save, children, busy = false, disabled }: PropsWithChildren<{ label: string; save: () => Promise<void | false>; busy?: boolean; disabled?: boolean }>) {
  const write = useAdminWrite();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy && !disabled) void write.run(save);
  };
  return <form className="management-form" aria-label={label} onSubmit={submit}>
    <fieldset disabled={write.pending || busy}>
      {children}
      <button type="submit" disabled={disabled} className="primary-button">{write.pending ? "正在保存" : label}</button>
    </fieldset>
    {write.error ? <p className="form-error" role="alert">{write.error}</p> : null}
    {write.saved && disabled !== false ? <p role="status">已保存</p> : null}
  </form>;
}

export function AdminTabs<T extends string>({ tabs, selected, onSelect }: {
  tabs: readonly { id: T; label: string }[];
  selected: T;
  onSelect: (id: T) => void;
}) {
  return <nav className="management-tabs" aria-label="管理功能">
    {tabs.map(({ id, label }) => <button type="button" key={id} className="secondary-button" aria-pressed={id === selected}
      onClick={() => onSelect(id)}>{label}</button>)}
  </nav>;
}

export function AdminPager({ result, onPage }: { result: PageResult<unknown>; onPage: (page: number) => void }) {
  return <div className="management-actions" data-single-page={result.page === 1 && result.total <= result.pageSize}>
    <button type="button" className="secondary-button" disabled={result.page <= 1} onClick={() => onPage(result.page - 1)}>上一页</button>
    <span>第 {result.page} 页 · 共 {result.total} 条</span>
    <button type="button" className="secondary-button" disabled={result.page * result.pageSize >= result.total}
      onClick={() => onPage(result.page + 1)}>下一页</button>
  </div>;
}

const actionLabels: Record<string, string> = {
  CREATE_COMMUNITY: "创建社区", UPDATE_COMMUNITY: "修改社区资料", UPDATE_MEMBER: "更新成员", REVIEW_JOIN_REQUEST: "审批加入申请",
  CREATE_SECTION: "创建分区", UPDATE_SECTION: "修改分区", REORDER_SECTIONS: "调整分区顺序", PUBLISH_ANNOUNCEMENT: "发布公告",
  SAVE_COMMUNITY_THEME: "保存社区主题", SAVE_CUSTOM_FIELD: "保存资料字段", UPDATE_PROFILE_CARD: "更新成员资料卡",
  SAVE_LEADERBOARD: "保存排行榜", DELETE_LEADERBOARD: "删除排行榜", SAVE_TAG: "保存标签", SAVE_CHANNEL: "保存频道",
  UPDATE_MODERATION_POLICY: "修改审核策略", SAVE_SENSITIVE_WORD: "保存词条", DELETE_SENSITIVE_WORD: "删除词条",
  CONTENT_BLOCKED_BY_RULE: "规则拦截内容", CONTENT_BLOCKED_ON_AI_FAILURE: "模型不可用时拦截内容",
  DENIED_MODERATION_ACCESS: "拒绝访问审核内容", DELETE_FILE: "删除文件", UPDATE_ACCOUNT_STATUS: "更新账号状态",
};

export function ManagementRecords({ read }: {
  read: (query: PaginationQuery, signal: AbortSignal) => Promise<PageResult<ManagementRecord>>;
}) {
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => read({ page }, signal), [page, read]);
  return <AdminRead result={result}>{(data) => <>
    {data.items.length ? <ul className="management-list">
      {data.items.map((record) => <li key={record.id}>
        <strong>{actionLabels[record.action] ?? record.action}{record.target && record.target !== "—" ? " · " + record.target : ""}</strong>
        <p>{record.actor.displayName} · {fullDate(record.createdAt)}</p>
        {record.reason ? <p>{record.reason}</p> : null}
      </li>)}
    </ul> : <p role="status">暂无操作记录</p>}
    <AdminPager result={data} onPage={setPage} />
  </>}</AdminRead>;
}
