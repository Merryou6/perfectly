import { useState } from "react";
import { AdminTabs, ManagementFrame, ManagementRecords } from "@/components/management/AdminUi";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { platformAdminApi } from "@/services/platform-admin";
import { managementAvailable } from "@/services/management";
import { PLATFORM_MANAGEMENT_PATH, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { PlatformUsers } from "./PlatformUsers";
import { PlatformCommunities } from "./PlatformCommunities";

const tabs = [
  { id: "users", label: "用户管理" },
  { id: "communities", label: "平台社区" },
  { id: "records", label: "操作记录" },
] as const;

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
  return <>
    <AdminTabs tabs={tabs} selected={tab} onSelect={setTab} />
    <section className="management-panel" aria-label={tabs.find(({ id }) => id === tab)?.label}>
      <h2>{tabs.find(({ id }) => id === tab)?.label}</h2>
      {tab === "users" ? <PlatformUsers /> : null}
      {tab === "communities" ? <PlatformCommunities /> : null}
      {tab === "records" ? <ManagementRecords read={platformAdminApi.records} /> : null}
    </section>
  </>;
}
