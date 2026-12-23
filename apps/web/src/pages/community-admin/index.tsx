import { DropdownSelect } from "@/components/DropdownSelect";
import { useCallback, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import type { CommunityAdminDetail, ManagedCommunityChoice } from "@perfectly/contracts";
import { AdminRead, AdminTabs, ManagementFrame, ManagementRecords, useAdminRead } from "@/components/management/AdminUi";
import { ContentReviewPanel } from "@/components/management/ContentReviewPanel";
import { ModerationPolicyPanel, RejectedSubmissions, SensitiveWordsPanel } from "@/components/management/ModerationPolicyPanels";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { communityAdminApi, communityManagementPath, managedCommunities, managementAvailable } from "@/services/management";
import { useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { CommunitySettingsForm, SectionsPanel, TagsPanel } from "./SettingsPanels";
import { MemberPanel, RequestsPanel } from "./MembersPanels";
import { EventHooksPanel } from "./EventHooksPanel";
import { LiveEventHooksPanel } from "./LiveEventHooksPanel";
import { StatisticsPanel } from "@/components/management/StatisticsPanel";

const tabs = [
  { id: "settings", label: "社区资料" },
  { id: "requests", label: "加入申请" },
  { id: "members", label: "成员" },
  { id: "sections", label: "分区和规则" },
  { id: "tags", label: "标签" },
  { id: "moderation", label: "内容审核" },
  { id: "policy", label: "审核策略" },
  { id: "words", label: "社区词条" },
  { id: "blocked", label: "文本拦截记录" },
  { id: "records", label: "操作记录" },
  { id: "hooks", label: "事件回调" },
  { id: "statistics", label: "社区统计" },
] as const;
type Tab = typeof tabs[number]["id"];
const visibleTabs = __MOCK_MODE__ ? tabs : tabs.filter(({ id }) => id !== "tags");

export default function CommunityAdminPage() {
  const { params } = useRouter();
  const signedIn = useSignedInRoute(communityManagementPath, params, !managementAvailable);
  const token = useAuthStore((state) => state.token);
  const id = params.communityId === undefined ? undefined : Number(params.communityId);
  return <ManagementFrame title="社区管理">
    {!managementAvailable ? <PageState kind="error" title="社区管理服务尚未接入" />
      : signedIn ? <CommunityDirectory key={token} requestedId={id}
        initialTab={params.tab === "requests" || params.tab === "hooks" ? params.tab : "settings"} /> : <SessionState allowSwitch />}
  </ManagementFrame>;
}

function CommunityDirectory({ requestedId, initialTab }: { requestedId?: number; initialTab: Tab }) {
  const choices = useAdminRead(managedCommunities, []);
  const [selection, setSelection] = useState<number>();
  return <AdminRead result={choices}>{(items) => {
    const id = selection ?? requestedId ?? items[0]?.id;
    const allowed = items.some((item) => item.id === id);
    return <>
      {items.length ? <CommunityChooser items={items} id={allowed ? id : undefined} onSelect={setSelection} /> : null}
      {allowed && id !== undefined ? <CommunityAdmin key={id} id={id} initialTab={selection === undefined ? initialTab : "settings"} />
        : <PageState kind="error" title="没有此社区的管理权限" message="可以管理的社区会显示在选择列表中。" />}
    </>;
  }}</AdminRead>;
}

export function CommunityChooser({ items, id, onSelect }: {
  items: ManagedCommunityChoice[]; id?: number; onSelect: (id: number) => void;
}) {
  return <label className="management-field management-chooser">当前社区
    <DropdownSelect
      label="当前社区"
      value={id ?? ""}
      options={[
        ...(id === undefined ? [{ value: "", label: "请选择", disabled: true }] : []),
        ...(items.map((item) => ({ value: item.id, label: `${item.name}${item.status === "NORMAL" ? "" : "（已停用）"}` }))),
      ]}
      onChange={(nextValue) => onSelect(Number(nextValue))}
    />
  </label>;
}

function CommunityAdmin({ id, initialTab }: { id: number; initialTab: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const detail = useAdminRead((signal) => communityAdminApi.detail(id, signal), [id]);
  const records = useCallback((query: { page?: number }, signal: AbortSignal) => communityAdminApi.records(id, query, signal), [id]);
  const update = (data: CommunityAdminDetail) => detail.setData(data);

  return <AdminRead result={detail}>{(data) => <>
    <AdminTabs tabs={visibleTabs} selected={tab} onSelect={setTab} />
    <section className="management-panel" aria-label={tabs.find((item) => item.id === tab)?.label}>
      <h2>{tabs.find((item) => item.id === tab)?.label}</h2>
      {tab === "settings" ? <>
        <CommunitySettingsForm initial={data} save={async (input) => update(await communityAdminApi.settings(id, input))} />
        {data.status === "NORMAL" ? <div className="management-actions management-links">
          <button type="button" className="secondary-button" onClick={() =>
            void Taro.navigateTo({ url: `/pages/card-editor/index?communityId=${id}&pageKey=home` })}>管理卡片</button>
          <button type="button" className="secondary-button" onClick={() =>
            void Taro.navigateTo({ url: `/pages/channels/index?communityId=${id}` })}>管理社区频道</button>
          <button type="button" className="secondary-button" onClick={() =>
            void Taro.navigateTo({ url: `/pages/customization/index?communityId=${id}&manage=1` })}>管理自定义字段和排行榜</button>
        </div> : null}
      </> : null}
      {tab === "requests" ? <RequestsPanel id={id} /> : null}
      {tab === "members" ? <MemberPanel id={id} /> : null}
      {tab === "sections" ? <SectionsPanel community={data} update={update} /> : null}
      {tab === "tags" ? <TagsPanel community={data} update={update} /> : null}
      {tab === "moderation" ? <ContentReviewPanel communityId={id} sections={data.sections} /> : null}
      {tab === "policy" ? <ModerationPolicyPanel id={id} /> : null}
      {tab === "words" ? <SensitiveWordsPanel scope={id} /> : null}
      {tab === "blocked" ? <RejectedSubmissions communityId={id} /> : null}
      {tab === "records" ? <ManagementRecords read={records} /> : null}
      {tab === "hooks" ? (__MOCK_MODE__ ? <EventHooksPanel id={id} /> : <LiveEventHooksPanel id={id} />) : null}
      {tab === "statistics" ? <StatisticsPanel communityId={id} /> : null}
    </section>
  </>}</AdminRead>;
}
