import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import Taro from "@tarojs/taro";
import type { CommunityStatus, PlatformCommunityDetail, PlatformCommunityQuery } from "@perfectly/contracts";
import { AdminForm, AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { CommunitySettingsForm } from "@/pages/community-admin/SettingsPanels";
import { communityAdminApi, communityManagementPath } from "@/services/management";
import { platformAdminApi } from "@/services/platform-admin";
import { confirmAction } from "@/services/navigation";
import { useDetailSelection } from "./useDetailSelection";

const statusLabels: Record<CommunityStatus, string> = { NORMAL: "启用", FROZEN: "已停用", ARCHIVED: "已归档" };

export function PlatformCommunities() {
  const [draft, setDraft] = useState<PlatformCommunityQuery>({});
  const [query, setQuery] = useState<PlatformCommunityQuery>({ page: 1 });
  const { selected, select, headingRef } = useDetailSelection();
  const [creating, setCreating] = useState(false);
  const [slug, setSlug] = useState("");
  const result = useAdminRead((signal) => platformAdminApi.communities(query, signal), [query]);
  const refresh = () => result.retry();
  return <>
    <form className="management-form" aria-label="社区筛选" onSubmit={(event) => {
      event.preventDefault();
      select();
      setQuery({ ...draft, page: 1 });
    }}>
      <fieldset>
        <label className="management-field">社区名称或标识<input className="text-input" value={draft.keyword ?? ""}
          onChange={(event) => setDraft({ ...draft, keyword: event.target.value })} /></label>
        <label className="management-field">社区状态
          <DropdownSelect
            label="社区状态"
            value={draft.status ?? ""}
            options={[
              { value: "", label: "全部状态" },
              ...(Object.entries(statusLabels).map(([status, label]) => ({ value: status, label }))),
            ]}
            onChange={(nextValue) => setDraft({ ...draft, status: nextValue as CommunityStatus || undefined })}
          />
        </label>
        <button type="submit" className="primary-button">查询社区</button>
        <button type="button" className="secondary-button" onClick={() => { setCreating(!creating); setSlug(""); select(); }}>
          {creating ? "取消创建" : "新建社区"}
        </button>
      </fieldset>
    </form>
    {creating ? <CommunitySettingsForm initial={{ name: "", description: "", joinApprovalRequired: false, memberPostingOnly: true }}
      label="创建社区" save={async (data) => {
        const created = await platformAdminApi.createCommunity({ ...data, slug: slug.trim() });
        setCreating(false);
        select(created.community.id);
        refresh();
      }}>
      <label className="management-field">社区标识<input className="text-input" required maxLength={40} value={slug}
        onChange={(event) => setSlug(event.target.value)} /></label>
    </CommunitySettingsForm> : null}
    <AdminRead result={result}>{(data) => <>
      {data.items.length ? <ul className="management-list" aria-label="平台社区列表">{data.items.map((item) => <li key={item.id}>
        <div className="management-item-heading">
          <span><strong>{item.name}</strong> · {item.slug} · {statusLabels[item.status]}</span>
          <button type="button" className="secondary-button" aria-label={"查看社区 " + item.name} onClick={() => { select(item.id); setCreating(false); }}>
            查看社区
          </button>
        </div>
      </li>)}</ul> : <p role="status">没有符合条件的社区</p>}
      <AdminPager result={data} onPage={(page) => { select(); setQuery({ ...query, page }); }} />
    </>}</AdminRead>
    {selected !== undefined ? <CommunityDetail key={selected} id={selected} headingRef={headingRef} onSaved={refresh} /> : null}
  </>;
}

function CommunityDetail({ id, headingRef, onSaved }: { id: number; headingRef: React.Ref<HTMLHeadingElement>; onSaved: () => void }) {
  const result = useAdminRead((signal) => platformAdminApi.community(id, signal), [id]);
  return <AdminRead result={result}>{({ community, administrators }) => {
    const update = (next: PlatformCommunityDetail) => { result.setData(next); onSaved(); };
    const identity = `「${community.name}」（${community.slug}）`;
    return <section className="management-panel" aria-label="平台社区详情">
      <h3 tabIndex={-1} ref={headingRef}>{community.name} · {statusLabels[community.status]}</h3>
      <p>社区标识　{community.slug}</p>
      <CommunitySettingsForm initial={community} save={async (data) => {
        const updated = await communityAdminApi.settings(id, data);
        const { sections: _sections, tags: _tags, ...summary } = updated;
        update({ community: summary, administrators });
      }} />
      <button type="button" className="secondary-button" onClick={() =>
        void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${id}` })}>进入社区管理</button>
      {community.status !== "ARCHIVED" ? <CommunityStatusForm key={community.status} current={community.status}
        name={identity} save={async (status, reason) => update(await platformAdminApi.communityStatus(id, { status, reason }))} /> : null}
      <h3>社区管理员</h3>
      <ul className="management-list">{administrators.map((user) => <li key={user.id}>
        {user.displayName} · @{user.username}{user.owner ? " · 社区所有者" : ""}{user.status !== "ACTIVE" ? " · 账号已受限" : ""}
      </li>)}</ul>
      {community.status === "NORMAL" ? <AppointmentForm community={identity} save={async (data) => update(await platformAdminApi.appointment(id, data))} /> : null}
    </section>;
  }}</AdminRead>;
}

function CommunityStatusForm({ current, name, save }: {
  current: "NORMAL" | "FROZEN"; name: string; save: (status: "NORMAL" | "FROZEN", reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const stopping = current === "NORMAL";
  const action = stopping ? "停用社区" : "启用社区";
  return <AdminForm label={action} save={async () => {
    if (!await confirmAction({
      title: action, content: stopping ? `${name}的公开入口与新发帖将关闭，历史内容仍可管理。` : `恢复 ${name} 的正常访问？`,
      confirmText: stopping ? "确认停用" : "确认启用",
    })) return false;
    await save(stopping ? "FROZEN" : "NORMAL", reason);
  }}>
    <label className="management-field">社区状态变更原因<input className="text-input" required maxLength={255}
      value={reason} onChange={(event) => setReason(event.target.value)} /></label>
  </AdminForm>;
}

function AppointmentForm({ community, save }: { community: string; save: (data: Parameters<typeof platformAdminApi.appointment>[1]) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<"APPOINT" | "REVOKE">("APPOINT");
  return <AdminForm label="保存管理员调整" save={async () => {
    const title = action === "APPOINT" ? "任命社区管理员" : "撤销社区管理员";
    const account = username.trim();
    const content = action === "APPOINT"
      ? `任命后，@${account} 可以管理${community}的成员、内容和设置。`
      : `撤销后，@${account} 将失去${community}的社区管理员权限。`;
    if (!await confirmAction({ title, content, confirmText: "确认调整" })) return false;
    await save({ username: account, action, reason });
  }}>
    <label className="management-field">管理员用户名<input className="text-input" maxLength={32} required value={username}
      onChange={(event) => setUsername(event.target.value)} /></label>
    <label className="management-field">管理员调整
      <DropdownSelect
        label="管理员调整"
        value={action}
        options={[{ value: "APPOINT", label: "任命" }, { value: "REVOKE", label: "撤销" }]}
        onChange={(nextValue) => setAction(nextValue as typeof action)}
      />
    </label>
    <label className="management-field">调整原因<input className="text-input" required maxLength={255} value={reason}
      onChange={(event) => setReason(event.target.value)} /></label>
  </AdminForm>;
}
