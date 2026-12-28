import { Avatar } from "@/components/Avatar";
import { DropdownSelect } from "@/components/DropdownSelect";
import { useRef, useState } from "react";
import type { CommunityAdminMember, ManagedJoinRequest, ManageMemberInput, ReviewJoinInput } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { communityAdminApi } from "@/services/management";
import { confirmAction, openMemberProfile } from "@/services/navigation";
import { fullDate } from "@/utils/date";

const statusText = { PENDING: "待审核", APPROVED: "已批准", REJECTED: "已拒绝", CANCELLED: "已撤销", LEFT: "已退出或移除" };

export function RequestsPanel({ id, onSaved, viewMember }: { viewMember: (username: string) => void; id: number; onSaved: () => void }) {
  const [processed, setProcessed] = useState<{ name: string; approved: boolean }>();
  const [status, setStatus] = useState("PENDING");
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => communityAdminApi.requests(id, { page, status: status || undefined }, signal), [id, page, status]);
  return <>
    <label className="management-field admin-search">申请状态
      <DropdownSelect
        label="申请状态"
        value={status}
        options={[
          { value: "", label: "全部申请" },
          ...(Object.entries(statusText).filter(([value]) => value !== "LEFT").map(([value, label]) => ({ value, label }))),
        ]}
        onChange={(nextValue) => { setStatus(nextValue); setPage(1); }}
      />
    </label>
    {processed && <div className="management-actions"><span role="status">已{processed.approved ? "批准" : "拒绝"} @{processed.name} 的申请</span>
      {processed.approved && <button className="text-button" onClick={() => viewMember(processed.name)}>查看成员</button>}</div>}
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list">{data.items.map((item) => <li key={item.id}>
        <div className="admin-identity"><Avatar name={item.user.displayName} src={item.user.avatarUrl} fileId={item.user.avatarFileId} />
          <button type="button" className="text-button" onClick={() => openMemberProfile(item.user.id)}>{item.user.displayName} · @{item.user.username}</button>
        </div>
        <p>{statusText[item.status]} · {fullDate(item.createdAt)}</p>
        {item.reason ? <p>{item.reason}</p> : null}
        {item.resolution?.reviewedAt && <p>处理于{fullDate(item.resolution.reviewedAt)}</p>}
        {item.resolution?.reason ? <p>审批说明：{item.resolution.reason}</p> : null}
        {item.status === "PENDING" ? <ReviewForm item={item} save={async (decision) => {
          await communityAdminApi.review(id, item.id, decision);
          setProcessed({ name: item.user.username, approved: decision.decision === "APPROVE" });
          onSaved();
          if (page > 1 && data.items.length === 1 && status) setPage(page - 1);
          else result.retry();
        }} /> : null}
      </li>)}</ul> : <p role="status">暂无符合条件的申请</p>}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </>;
}

function ReviewForm({ item, save }: { item: ManagedJoinRequest; save: (data: ReviewJoinInput) => Promise<void> }) {
  const [decision, setDecision] = useState<ReviewJoinInput["decision"]>();
  const [reason, setReason] = useState("");
  if (!decision) return <div className="management-actions member-actions">
    <button className="secondary-button" onClick={() => setDecision("REJECT")}>拒绝</button>
    <button className="primary-button" onClick={() => setDecision("APPROVE")}>批准</button>
  </div>;
  return <AdminForm label={decision === "APPROVE" ? "确认批准" : "确认拒绝"} save={() => {
    if (decision === "REJECT" && !reason.trim()) throw new Error("请说明拒绝原因");
    return save({ decision, reason: reason.trim() });
  }}>
    <label className="management-field">审批说明 {item.user.username}
      <input className="text-input" autoFocus maxLength={255} required={decision === "REJECT"} placeholder={decision === "REJECT" ? "请说明拒绝原因" : "选填"} value={reason} onChange={e => setReason(e.target.value)} />
    </label>
    <button className="secondary-button" type="button" onClick={() => setDecision(undefined)}>取消</button>
  </AdminForm>;
}

export function MemberPanel({ id, onProfile, username = "" }: { username?: string; id: number; onProfile?: (username: string) => void }) {
  const [opened, open] = useState<number>();
  const trigger = useRef<HTMLButtonElement | null>(null);
  const close = () => {
    open(undefined);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const [input, setInput] = useState(username);
  const [keyword, setKeyword] = useState(username);
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => communityAdminApi.members(id, { page, keyword }, signal), [id, page, keyword]);
  return <div className="member-directory" data-detail={opened !== undefined}>
    <form className="management-actions admin-search" onSubmit={(event) => { event.preventDefault(); setKeyword(input.trim()); setPage(1); open(undefined); }}>
      <label className="management-field">用户名或昵称<input className="text-input" maxLength={80}
        value={input} onChange={(event) => setInput(event.target.value)} /></label>
      <button type="submit" className="secondary-button">搜索成员</button>
    </form>
    <AdminRead result={result}>{(data) => <>
      {opened !== undefined && <button className="text-button member-drill" autoFocus onClick={close}>返回成员列表</button>}
      {data.items.length ? <ul className="management-list">{data.items.map((item) => <li key={item.user.id} data-open={opened === item.user.id}>
        <div className="admin-identity"><Avatar name={item.user.displayName} src={item.user.avatarUrl} fileId={item.user.avatarFileId} />
          <button type="button" className="text-button" onClick={() => openMemberProfile(item.user.id)}>{item.user.displayName} · @{item.user.username}</button>
        </div>
        <p>{item.role === "ADMIN" ? "社区管理员" : "普通成员"} · {statusText[item.status]}{item.postingRestricted ? " · 已限制发帖" : ""}</p>
        <button className="secondary-button member-drill" aria-label={"管理成员 " + item.user.username} onClick={event => {
          trigger.current = event.currentTarget;
          open(item.user.id);
        }}>查看详情</button>
        {onProfile && item.status === "APPROVED" && <button className="text-button member-fields" onClick={() => onProfile(item.user.username)}>编辑成员资料</button>}
        {item.manageable ? <MemberForm key={String(item.postingRestricted)} item={item} save={async (change) => {
          const updated = await communityAdminApi.member(id, item.user.id, change);
          if (!__MOCK_MODE__ && change.action === "REMOVE") {
            open(undefined);
            if (page > 1 && data.items.length === 1) setPage(page - 1);
            else result.retry();
            return;
          }
          result.setData((current) => current && { ...current, items: current.items.map((row) => row.user.id === item.user.id ? updated : row) });
        }} /> : null}
      </li>)}</ul> : <p role="status">暂无符合条件的成员</p>}
      <AdminPager result={data} onPage={page => { open(undefined); setPage(page); }} />
    </>}</AdminRead>
  </div>;
}

function MemberForm({ item, save }: { item: CommunityAdminMember; save: (data: ManageMemberInput) => Promise<void> }) {
  const [action, setAction] = useState<ManageMemberInput["action"]>();
  const [reason, setReason] = useState("");
  const labels = { REMOVE: "移出社区", ALLOW: "解除发帖限制", RESTRICT: "限制发帖" };
  const toggle = item.postingRestricted ? "ALLOW" : "RESTRICT";
  if (!action) return <div className="management-actions member-actions">
    <button className="secondary-button" onClick={() => setAction(toggle)}>{labels[toggle]}</button>
    <button className="text-button admin-danger" onClick={() => setAction("REMOVE")}>移出社区</button>
  </div>;
  return <AdminForm label={"确认" + labels[action]} save={async () => {
    if (!reason.trim()) throw new Error("请填写处理原因");
    if (action === "REMOVE" && !await confirmAction({ title: "移出社区", content: `确定将${item.user.displayName}移出当前社区？其他社区不受影响。`, confirmText: "移出" })) return false;
    await save({ action, reason: reason.trim() });
    setAction(undefined);
  }}>
    <label className="management-field">处理原因 {item.user.username}
      <input className="text-input" autoFocus required maxLength={255} value={reason} onChange={event => setReason(event.target.value)} />
    </label>
    <button type="button" className="secondary-button" onClick={() => setAction(undefined)}>取消</button>
  </AdminForm>;
}
