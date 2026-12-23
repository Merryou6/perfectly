import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import type { CommunityAdminMember, ManagedJoinRequest, ManageMemberInput, ReviewJoinInput } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { communityAdminApi } from "@/services/management";
import { confirmAction } from "@/services/navigation";
import { fullDate } from "@/utils/date";

const statusText = { PENDING: "待审核", APPROVED: "已批准", REJECTED: "已拒绝", CANCELLED: "已撤销", LEFT: "已退出或移除" };

export function RequestsPanel({ id }: { id: number }) {
  const [status, setStatus] = useState("PENDING");
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => communityAdminApi.requests(id, { page, status: status || undefined }, signal), [id, page, status]);
  return <>
    <label className="management-field">申请状态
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
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list">{data.items.map((item) => <li key={item.id}>
        <strong>{item.user.displayName} · @{item.user.username}</strong>
        <p>{statusText[item.status]} · {fullDate(item.createdAt)}</p>
        {item.reason ? <p>{item.reason}</p> : null}
        {item.resolution?.reason ? <p>审批说明：{item.resolution.reason}</p> : null}
        {item.status === "PENDING" ? <ReviewForm item={item} save={async (decision) => {
          await communityAdminApi.review(id, item.id, decision);
          if (page > 1 && data.items.length === 1 && status) setPage(page - 1);
          else result.retry();
        }} /> : null}
      </li>)}</ul> : <p role="status">暂无符合条件的申请</p>}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </>;
}

function ReviewForm({ item, save }: { item: ManagedJoinRequest; save: (data: ReviewJoinInput) => Promise<void> }) {
  const [decision, setDecision] = useState<ReviewJoinInput["decision"]>("APPROVE");
  const [reason, setReason] = useState("");
  return <AdminForm label="提交审批" save={() => save({ decision, reason })}>
    <label className="management-field">审批结论 {item.user.username}
      <DropdownSelect
        label={`审批结论 ${item.user.username}`}
        value={decision}
        options={[{ value: "APPROVE", label: "批准" }, { value: "REJECT", label: "拒绝" }]}
        onChange={(nextValue) => setDecision(nextValue as ReviewJoinInput["decision"])}
      />
    </label>
    <label className="management-field">审批说明 {item.user.username}
      <input className="text-input" maxLength={255} required={decision === "REJECT"} value={reason} onChange={(event) => setReason(event.target.value)} />
    </label>
  </AdminForm>;
}

export function MemberPanel({ id }: { id: number }) {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const result = useAdminRead((signal) => communityAdminApi.members(id, { page, keyword }, signal), [id, page, keyword]);
  return <>
    <form className="management-actions" onSubmit={(event) => { event.preventDefault(); setKeyword(input.trim()); setPage(1); }}>
      <label className="management-field">用户名或昵称<input className="text-input" maxLength={80}
        value={input} onChange={(event) => setInput(event.target.value)} /></label>
      <button type="submit" className="secondary-button">搜索成员</button>
    </form>
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list">{data.items.map((item) => <li key={item.user.id}>
        <strong>{item.user.displayName} · @{item.user.username}</strong>
        <p>{item.role === "ADMIN" ? "社区管理员" : "普通成员"} · {statusText[item.status]}{item.postingRestricted ? " · 已限制发帖" : ""}</p>
        {item.manageable ? <MemberForm key={String(item.postingRestricted)} item={item} save={async (change) => {
          const updated = await communityAdminApi.member(id, item.user.id, change);
          if (!__MOCK_MODE__ && change.action === "REMOVE") {
            if (page > 1 && data.items.length === 1) setPage(page - 1);
            else result.retry();
            return;
          }
          result.setData((current) => current && { ...current, items: current.items.map((row) => row.user.id === item.user.id ? updated : row) });
        }} /> : null}
      </li>)}</ul> : <p role="status">暂无符合条件的成员</p>}
      <AdminPager result={data} onPage={setPage} />
    </>}</AdminRead>
  </>;
}

function MemberForm({ item, save }: { item: CommunityAdminMember; save: (data: ManageMemberInput) => Promise<void> }) {
  const [action, setAction] = useState<ManageMemberInput["action"]>(item.postingRestricted ? "ALLOW" : "RESTRICT");
  const [reason, setReason] = useState("");
  return <AdminForm label="更新成员" save={async () => {
    if (action === "REMOVE" && !await confirmAction({ title: "移除成员", content: "移除只影响当前社区的成员关系。", confirmText: "移除" })) return false;
    await save({ action, reason });
  }}>
    <label className="management-field">成员操作 {item.user.username}
      <DropdownSelect
        label={`成员操作 ${item.user.username}`}
        value={action}
        options={[
          ...(item.postingRestricted ? [{ value: "ALLOW", label: "解除发帖限制" }] : [{ value: "RESTRICT", label: "限制发帖" }]),
          { value: "REMOVE", label: "移除成员" },
        ]}
        onChange={(nextValue) => setAction(nextValue as ManageMemberInput["action"])}
      />
    </label>
    <label className="management-field">处理原因 {item.user.username}
      <input className="text-input" required maxLength={255} value={reason} onChange={(event) => setReason(event.target.value)} />
    </label>
  </AdminForm>;
}
