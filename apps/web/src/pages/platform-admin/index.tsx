import { DropdownSelect } from "@/components/DropdownSelect";
import { useState } from "react";
import { AdminRead, AdminTabs, ManagementFrame, ManagementRecords, useAdminRead } from "@/components/management/AdminUi";
import { ContentReviewPanel } from "@/components/management/ContentReviewPanel";
import { SensitiveWordsPanel } from "@/components/management/ModerationPolicyPanels";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { platformAdminApi } from "@/services/platform-admin";
import { communityAdminApi, managedCommunities, managementAvailable } from "@/services/management";
import { PLATFORM_MANAGEMENT_PATH, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { PlatformTags } from "./PlatformTags";
import { PlatformUsers } from "./PlatformUsers";
import { PlatformCommunities } from "./PlatformCommunities";
import { PlatformStatistics } from "@/components/management/StatisticsPanel";
import "./index.css";

const tabs = [
  { id: "users", label: "用户管理" },
  { id: "communities", label: "平台社区" },
  { id: "tags", label: "全局标签" },
  { id: "moderation", label: "平台内容审核" },
  { id: "words", label: "平台词条" },
  { id: "records", label: "操作记录" },
  { id: "statistics", label: "使用统计" },
] as const;
const visibleTabs = __MOCK_MODE__ ? tabs.filter(({ id }) => id !== "tags") : tabs;

export default function PlatformAdminPage() {
  const signedIn = useSignedInRoute(PLATFORM_MANAGEMENT_PATH, {}, !managementAvailable);
  const { user, token } = useAuthStore();
  return <ManagementFrame title="平台管理">
    {!managementAvailable ? <PageState kind="error" title="平台管理服务尚未接入" />
      : !signedIn ? <SessionState allowSwitch />
      : user?.role !== "ADMIN" ? <PageState kind="error" title="只有平台管理员可以访问" />
      : <PlatformAdmin key={token} />}
  </ManagementFrame>;
}

function PlatformAdmin() {
  const [tab, setTab] = useState<typeof tabs[number]["id"]>("users");
  return <div className="platform-workspace">
    <AdminTabs tabs={visibleTabs} selected={tab} onSelect={setTab} />
    <section className="management-panel" aria-label={tabs.find(({ id }) => id === tab)?.label}>
      <h2>{tabs.find(({ id }) => id === tab)?.label}</h2>
      {tab === "users" ? <PlatformUsers /> : null}
      {tab === "communities" ? <PlatformCommunities /> : null}
      {tab === "tags" ? <PlatformTags /> : null}
      {tab === "records" ? <ManagementRecords read={platformAdminApi.records} /> : null}
      {tab === "moderation" ? <PlatformModeration /> : null}
      {tab === "words" ? <SensitiveWordsPanel scope="platform" /> : null}
      {tab === "statistics" ? <PlatformStatistics /> : null}
    </section>
  </div>;
}

function PlatformModeration() {
  const [communityId, setCommunity] = useState(0);
  const choices = useAdminRead(managedCommunities, []);
  return <AdminRead result={choices}>{(items) => <>
    <label className="management-field">所属社区
      <DropdownSelect
        label="所属社区"
        value={communityId}
        options={[
          { value: 0, label: "全部社区" },
          ...(items.map(({ id, name }) => ({ value: id, label: name }))),
        ]}
        onChange={setCommunity}
      />
    </label>
    {communityId ? <ScopedContent key={communityId} id={communityId} /> : <ContentReviewPanel />}
  </>}</AdminRead>;
}

function ScopedContent({ id }: { id: number }) {
  const context = useAdminRead((signal) => communityAdminApi.detail(id, signal), [id]);
  return <AdminRead result={context}>{({ sections }) => <ContentReviewPanel communityId={id} sections={sections} />}</AdminRead>;
}
