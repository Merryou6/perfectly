import { useState } from "react";
import { useRouter } from "@tarojs/taro";
import { ArrowLeft } from "lucide-react";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { backOrHome, SOCIAL_PATH, useSignedInRoute } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import { Friends, PublicProfile } from "./Friends";
import { Notifications } from "./Notifications";
import "./index.css";

const tabs = [
  ["friends", "好友"],
  ["incoming", "收到的申请"],
  ["outgoing", "发出的申请"],
  ["notifications", "站内通知"],
] as const;

export default function SocialPage() {
  const { params } = useRouter();
  const token = useAuthStore((state) => state.token);
  const signedIn = useSignedInRoute(SOCIAL_PATH, params, !socialAvailable);
  return (
    <PageFrame className="social-page">
      {socialAvailable ? signedIn ? <SocialContent key={`${token}:${params.userId ?? params.tab}`}
        userId={params.userId} initialTab={params.tab} /> : <SessionState allowSwitch />
        : <PageState kind="error" title="好友与通知尚未接入" action={{ label: "返回", run: backOrHome }} />}
    </PageFrame>
  );
}

function SocialContent({ userId, initialTab }: { userId?: string; initialTab?: string }) {
  const [tab, setTab] = useState<(typeof tabs)[number][0]>(() => tabs.find(([id]) => id === initialTab)?.[0] ?? "friends");
  const viewingProfile = userId !== undefined;
  return (
    <main className="social-layout">
      <header className="social-heading">
        <button type="button" className="icon-button raised-surface social-back" onClick={backOrHome} aria-label="返回"><ArrowLeft size={18} aria-hidden="true" /></button>
        <h1>{viewingProfile ? "公开资料" : "好友与通知"}</h1>
      </header>
      {!viewingProfile ? (
        <nav className="social-tabs" aria-label="好友与通知">
          {tabs.map(([id, label]) => <button key={id} className="secondary-button" type="button"
            aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>{label}</button>)}
        </nav>
      ) : null}
      <div className="social-panel">
        {viewingProfile ? <PublicProfile userId={Number(userId)} /> : tab === "notifications" ? <Notifications /> : <Friends key={tab} view={tab} />}
      </div>
    </main>
  );
}
