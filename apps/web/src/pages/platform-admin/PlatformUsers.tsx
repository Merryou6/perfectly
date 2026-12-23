import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type { PlatformUserDetail, PlatformUserQuery, UserAdminAction, UserStatus } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { platformAdminApi } from "@/services/platform-admin";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";

const statusLabels: Record<UserStatus, string> = { ACTIVE: "正常", DISABLED: "已禁用", DELETED: "已删除" };
const actionLabels: Record<UserAdminAction, string> = { DISABLE: "禁用账号", ENABLE: "解禁账号", DELETE: "删除账号" };

export function PlatformUsers() {
  const [draft, setDraft] = useState<PlatformUserQuery>({});
  const [query, setQuery] = useState<PlatformUserQuery>({ page: 1 });
  const [selected, setSelected] = useState<number>();
  const result = useAdminRead((signal) => platformAdminApi.users(query, signal), [query]);
  const apply = (change: Partial<PlatformUserQuery>) => setDraft({ ...draft, ...change });
  return <>
    <form className="management-form" aria-label="用户筛选" onSubmit={(event) => {
      event.preventDefault();
      setSelected(undefined);
      setQuery({ ...draft, page: 1 });
    }}>
      <fieldset>
        <label className="management-field">用户名<input className="text-input" value={draft.username ?? ""} maxLength={32}
          onChange={(event) => apply({ username: event.target.value })} /></label>
        <label className="management-field">昵称<input className="text-input" value={draft.displayName ?? ""} maxLength={32}
          onChange={(event) => apply({ displayName: event.target.value })} /></label>
        <label className="management-field">账号状态
          <DropdownSelect
            label="账号状态"
            value={draft.status ?? ""}
            options={[
              { value: "", label: "全部状态" },
              ...(Object.entries(statusLabels).map(([status, label]) => ({ value: status, label }))),
            ]}
            onChange={(nextValue) => apply({ status: nextValue as UserStatus || undefined })}
          />
        </label>
        <PollDeadlinePicker label="注册起日（北京时间）" title="选择注册起日" hint="可留空" mode="date"
          value={draft.dateFrom ?? ""} onChange={(dateFrom) => apply({ dateFrom: dateFrom || undefined })} disabled={false} />
        <PollDeadlinePicker label="注册止日（北京时间）" title="选择注册止日" hint="可留空" mode="date"
          value={draft.dateTo ?? ""} onChange={(dateTo) => apply({ dateTo: dateTo || undefined })} disabled={false} />
        <button type="submit" className="primary-button">查询用户</button>
      </fieldset>
    </form>
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list" aria-label="用户列表">{data.items.map((user) => <li key={user.id}>
        <div className="management-item-heading">
          <span><strong>{user.displayName}</strong> · @{user.username} · {statusLabels[user.status]}</span>
          <button type="button" className="secondary-button" onClick={() => setSelected(user.id)}>查看用户 {user.username}</button>
        </div>
      </li>)}</ul> : <p role="status">没有符合条件的用户</p>}
      <AdminPager result={data} onPage={(page) => { setSelected(undefined); setQuery({ ...query, page }); }} />
    </>}</AdminRead>
    {selected !== undefined ? <UserDetail key={selected} id={selected} onSaved={() => {
      if ((query.page ?? 1) > 1 && query.status && result.data?.items.length === 1) setQuery({ ...query, page: query.page! - 1 });
      else result.retry();
    }} /> : null}
  </>;
}

function UserDetail({ id, onSaved }: { id: number; onSaved: () => void }) {
  const result = useAdminRead((signal) => platformAdminApi.user(id, signal), [id]);
  return <AdminRead result={result}>{(user) => <section className="management-panel" aria-label="用户详情">
    <h3>{user.displayName} · @{user.username}</h3>
    <p>{statusLabels[user.status]} · {user.role === "ADMIN" ? "平台管理员" : "普通账号"} · 注册于 {fullDate(user.createdAt)}</p>
    <UserActionForm key={user.status} user={user} save={async (action, reason) => {
      const updated = await platformAdminApi.userStatus(id, { action, reason });
      result.setData(updated);
      onSaved();
    }} />
  </section>}</AdminRead>;
}

function UserActionForm({ user, save }: { user: PlatformUserDetail; save: (action: UserAdminAction, reason: string) => Promise<void> }) {
  const entries = Object.entries(user.actions) as [UserAdminAction, NonNullable<PlatformUserDetail["actions"][UserAdminAction]>][];
  const allowed = entries.filter(([, permission]) => permission.allowed);
  const [action, setAction] = useState(allowed[0]?.[0] ?? "DISABLE");
  const [reason, setReason] = useState("");
  const blocked = [...new Set(entries.filter(([, permission]) => !permission.allowed).map(([, permission]) => permission.reason))];
  return <>
    {blocked.map((reason) => <p className="muted" key={reason}>{reason}</p>)}
    {allowed.length ? <AdminForm label="提交账号操作" save={async () => {
      if (!await confirmAction({
        title: actionLabels[action], content: `确认对 @${user.username} 执行此操作？`, confirmText: actionLabels[action],
      })) return false;
      await save(action, reason);
    }}>
      <label className="management-field">账号操作
        <DropdownSelect
          label="账号操作"
          value={action}
          options={allowed.map(([value]) => ({ value, label: actionLabels[value] }))}
          onChange={(nextValue) => setAction(nextValue as UserAdminAction)}
        />
      </label>
      <label className="management-field">处理原因<input className="text-input" required value={reason} maxLength={255}
        onChange={(event) => setReason(event.target.value)} /></label>
    </AdminForm> : null}
  </>;
}
