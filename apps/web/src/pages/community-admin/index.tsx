import { useCommunityPresence } from "@/services/presence";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { ArrowLeft, ChartNoAxesCombined, Contact, History, Inbox, Layers3, Megaphone, Menu,
  Palette, PanelsTopLeft, Settings2, ShieldCheck, Trophy, UserRoundPlus, Users, X, Zap } from "lucide-react";
import type { ManagedCommunityChoice } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { DropdownSelect } from "@/components/DropdownSelect";
import { AdminRead, AdminTabs, confirmDiscard, ManagementRecords, useAdminRead } from "@/components/management/AdminUi";
import { StatisticsPanel } from "@/components/management/StatisticsPanel";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { usePublishedAppearance } from "@/decoration/CommunitySurface";
import { DecorationBackdrop, useMediaQuery } from "@/decoration/Surface";
import { themeColors } from "@/decoration/theme";
import { communityAdminApi, communityManagementPath, managedCommunities, managementAvailable } from "@/services/management";
import { moderationApi } from "@/services/moderation";
import { backOrHome, useSignedInRoute } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";
import { useWallpaperStore } from "@/store/wallpaper";
import { CustomizationAdmin, type BoardDraft } from "../customization/CustomizationAdmin";

import { CommunitySettingsForm, SectionsPanel, TagsPanel } from "./SettingsPanels";
import { MemberPanel, RequestsPanel } from "./MembersPanels";
import { EventHooksPanel } from "./EventHooksPanel";
import { ReviewWorkspace, type ReviewMemory } from "./ReviewWorkspace";
import { PublishAnnouncementPanel } from "./PublishAnnouncementPanel";
import { ModerationPolicyWorkspace } from "./ModerationPolicyWorkspace";
import "./workspace.css";

const DecorationEditor = lazy(() => import("@/decoration/Editor"));

const groups = [
  ["日常管理", [["moderation", "内容审核", Inbox], ["announcements", "社区公告", Megaphone],
    ["requests", "加入申请", UserRoundPlus], ["members", "成员管理", Users]]],
  ["社区设置", [["settings", "社区资料", Settings2], ["sections", "分区与发帖规则", Layers3],
    ["decoration", "社区装修", Palette],
    ["fields", "成员资料卡", Contact], ["boards", "排行榜", Trophy]]],
  ["内容安全", [["policy", "审核策略", ShieldCheck], ["hooks", "事件回调", Zap]]],
  ["数据与记录", [["statistics", "社区统计", ChartNoAxesCombined], ["records", "操作记录", History]]],
] as const;
const pages = groups.flatMap(([, entries]) => [...entries]);
const subpages = { tags: "sections", words: "policy", blocked: "policy", values: "fields" } as const;
type Tab = typeof groups[number][1][number][0] | keyof typeof subpages;
const restricted = new Set<string>(["announcements", "decoration", "fields", "values", "boards"]);
function available(tab: string, active: boolean): tab is Tab {
  if (!active && restricted.has(tab)) return false;
  if (!__MOCK_MODE__ && tab === "tags") return false;
  return pages.some(([key]) => key === tab) || Object.prototype.hasOwnProperty.call(subpages, tab);
}

export default function CommunityAdminPage() {
  const { params } = useRouter();
  const signedIn = useSignedInRoute(communityManagementPath, params, !managementAvailable);
  const token = useAuthStore((state) => state.token);
  return <PageFrame className="admin-frame">
    {!managementAvailable ? <PageState kind="error" title="社区管理服务尚未接入" />
      : signedIn ? <CommunityDirectory key={token} requestedId={params.communityId === undefined ? undefined : Number(params.communityId)}
        initialTab={params.tab} fileQueue={params.type === "FILE"} /> : <SessionState allowSwitch />}
  </PageFrame>;
}

function CommunityDirectory({ requestedId, initialTab, fileQueue }: { fileQueue: boolean; requestedId?: number; initialTab?: string }) {
  const choices = useAdminRead(managedCommunities, []);
  const [selection, setSelection] = useState<number>();
  return <AdminRead result={choices}>{(items) => {
    const selected = items.find(item => item.id === (selection ?? requestedId ?? items[0]?.id));
    if (!selected) return <main className="management">
      <button className="text-button" onClick={backOrHome}><ArrowLeft size={16} />返回</button>
      <PageState kind="error" title="没有此社区的管理权限" />
      {items.length > 0 && <CommunityChooser items={items} onSelect={setSelection} />}
    </main>;
    return <Workspace key={selected.id} choice={selected} choices={items} switchCommunity={setSelection}
      fileQueue={selection === undefined && fileQueue} initialTab={selection === undefined ? initialTab : undefined} />;
  }}</AdminRead>;
}

function CommunityChooser({ items, id, onSelect }: {
  items: ManagedCommunityChoice[]; id?: number; onSelect: (id: number) => void;
}) {
  return <DropdownSelect label="当前社区" className="admin-chooser" value={id} placeholder="选择社区"
    options={items.map(item => ({ value: item.id, label: item.name + (item.status === "NORMAL" ? "" : "（已停用）") }))}
    onChange={onSelect} />;
}

function Workspace({ choice, choices, switchCommunity, initialTab: requestedTab, fileQueue }: {
  fileQueue: boolean;
  choice: ManagedCommunityChoice; choices: ManagedCommunityChoice[]; switchCommunity: (id: number) => void; initialTab?: string;
}) {
  const { id } = choice;
  const user = useAuthStore(state => state.user);
  const detail = useAdminRead(signal => communityAdminApi.detail(id, signal), [id]);
  const active = (detail.data ?? choice).status === "NORMAL";
  const initialTab = requestedTab === "card" ? "fields" : requestedTab === "theme" || requestedTab === "cards" ? "decoration" : requestedTab;
  const [tab, setTab] = useState<Tab>(initialTab && available(initialTab, active) ? initialTab : "moderation");
  useCommunityPresence(tab === "decoration" ? undefined : detail.data?.id);
  const [invalidTab, setInvalidTab] = useState(!!initialTab && !available(initialTab, active));
  const current = tab in subpages ? subpages[tab as keyof typeof subpages] : tab;
  const label = pages.find(([key]) => key === current)?.[1];
  const drawer = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const review = useRef<ReviewMemory>({ query: { status: "PENDING", page: 1, type: fileQueue ? "FILE" : undefined } });
  const [target, setTarget] = useState<string>();
  const [boardDraft, setBoardDraft] = useState<BoardDraft>();
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const siteWallpaper = useWallpaperStore((state) => state.wallpaper);
  const solid = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const appearance = usePublishedAppearance(id, undefined, revision);
  const customAppearance = appearance && appearance.versionId !== null ? appearance : undefined;
  const adminGlass = !solid && (siteWallpaper !== "plain" || Boolean(customAppearance && customAppearance.theme.glass > 0));
  const adminDark = customAppearance ? themeColors(customAppearance.theme, prefersDark).dark : false;
  const records = useCallback((query: { page?: number }, signal: AbortSignal) => communityAdminApi.records(id, query, signal), [id]);
  const requests = useAdminRead(signal => communityAdminApi.requests(id, { status: "PENDING", pageSize: 1 }, signal), [id, revision]);
  const [pending, setPending] = useState<number>();
  useEffect(() => {
    if (tab === "moderation" && review.current.query.status === "PENDING" && !review.current.query.type &&
        !review.current.query.keyword && !review.current.query.targetId && !review.current.query.author && !review.current.query.sectionId && !review.current.query.dateFrom && !review.current.query.dateTo) return;
    const controller = new AbortController();
    void moderationApi.list({ communityId: id, status: "PENDING", pageSize: 1 }, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPending(data.total); }, () => { if (!controller.signal.aborted) setPending(undefined); });
    return () => controller.abort();
  }, [id, revision, tab === "moderation"]);
  useDidShow(() => setRevision(value => value + 1));
  useEffect(() => {
    if (!available(tab, active)) {
      setTab("moderation");
      setInvalidTab(true);
      setDirty(false);
      setBoardDraft(undefined);
    }
  }, [tab, active]);
  useEffect(() => {
    const wide = matchMedia("(min-width: 1100px)");
    const close = () => { if (wide.matches) drawer.current?.close(); };
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    const [path, query] = location.hash.slice(1).split("?");
    if (path !== communityManagementPath) return;
    const params = new URLSearchParams(query);
    params.set("communityId", String(id));
    params.set("tab", tab);
    params.delete("type");
    history.replaceState(history.state, "", `#${path}?${params}`);
    body.current?.scrollTo(0, 0);
    body.current?.closest(".admin-shell")?.querySelector(".admin-rail [aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [tab, id]);
  const leave = async (next: () => void, exiting = false) => {
    drawer.current?.close();
    if ((dirty || (exiting && boardDraft?.changed)) && !await confirmDiscard()) return;
    setDirty(false);
    next();
  };
  const navigate = (next: Tab, username?: string) => {
    if (next === tab) { drawer.current?.close(); return; }
    void leave(() => { setInvalidTab(false); setTarget(username); setTab(next); });
  };
  const navigation = <nav aria-label="社区管理导航">{groups.map(([title, entries]) => <div key={title}>
    <span className="admin-group">{title}</span>
    {entries.map(([key, name, Icon]) => {
      if (!available(key, active)) return null;
      const count = key === "moderation" ? pending : key === "requests" ? requests.data?.total : undefined;
      return <button key={key} type="button" aria-current={key === current ? "page" : undefined}
        onClick={() => navigate(key)}><Icon size={18} aria-hidden="true" />{name}
        {!!count && <b aria-hidden="true">{count}</b>}</button>;
    })}
  </div>)}</nav>;
  const name = detail.data?.name ?? choice.name;
  return <main className="admin-shell" data-admin-mode={adminGlass && adminDark ? "dark" : "light"} data-admin-glass={adminGlass ? "1" : undefined} data-admin-decorated={adminGlass && customAppearance ? "1" : undefined}>
    {adminGlass && customAppearance && <DecorationBackdrop appearance={customAppearance} active={tab !== "decoration"} />}
    <aside className="admin-rail">
      <div className="admin-brand">Perfectly<h1>社区管理</h1></div>
      {navigation}
      {user && <div className="admin-user"><Avatar name={user.displayName} src={user.avatarUrl} fileId={user.avatarFileId} />
        <div><strong>{user.displayName}</strong><small>{user.role === "ADMIN" ? "平台管理员" : "社区管理员"}</small></div></div>}
    </aside>
    <dialog className="admin-drawer" ref={drawer} aria-label="社区管理" onClick={event => {
      if (event.target === event.currentTarget) drawer.current?.close();
    }}>
      <div className="admin-brand">社区管理<button type="button" className="icon-button" aria-label="关闭菜单" onClick={() => drawer.current?.close()}><X size={18} /></button></div>
      {navigation}
    </dialog>
    <div className="admin-main">
      <header className="admin-bar">
        <button type="button" aria-label="管理菜单" className="icon-button admin-menu" onClick={() => {
          drawer.current?.showModal();
          drawer.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
        }}><Menu size={19} /></button>
        {choices.length > 1 ? <CommunityChooser id={id} items={choices.map(item => item.id === id ? { ...item, name } : item)}
          onSelect={next => { if (next !== id) void leave(() => switchCommunity(next), true); }} /> : <strong title={name}>{name}{!active && "（已停用）"}</strong>}
        <span className="admin-separator">/</span><span>{label}</span>
        <button type="button" className="text-button" onClick={() => void leave(backOrHome, true)}><ArrowLeft size={16} />返回社区</button>
      </header>
      {invalidTab && <p role="status" className="review-notice">当前社区无法使用该功能，已打开内容审核。</p>}
      <div className="admin-body" ref={body}>
        <AdminRead result={detail}>{data => tab === "moderation" ? <ReviewWorkspace community={data} memory={review.current}
          onCount={setPending} onSaved={() => setRevision(n => n + 1)} requests={requests.data?.total} navigate={navigate} /> :
          tab === "decoration" ? active && <Suspense fallback={<PageState kind="loading" message="正在准备装修编辑器" />}>
            <DecorationEditor community={data} onDirty={setDirty} onExit={()=>{setDirty(false);setRevision(n=>n+1);setTab("settings");}} />
          </Suspense> :
          <section key={tab} className={`management-panel admin-page admin-${tab}`} aria-label={label}>
            <h2>{label}</h2>
            {active && tab === "announcements" && <PublishAnnouncementPanel id={id} onDirty={setDirty}
              onViewHome={() => void leave(() => void Taro.navigateTo({ url: "/pages/feed/index?communityId=" + id }))} />}
            {tab === "settings" && <CommunitySettingsForm initial={data} onDirty={setDirty} save={async input => {
              detail.setData(await communityAdminApi.settings(id, input)); setDirty(false);
            }} />}
            {tab === "requests" && <RequestsPanel id={id} viewMember={name => navigate("members", name)} onSaved={() => setRevision(n => n + 1)} />}
            {tab === "members" && <MemberPanel id={id} username={target} onProfile={active ? username => navigate("values", username) : undefined} />}
            {__MOCK_MODE__ && current === "sections" && <AdminTabs tabs={[{ id: "sections", label: "分区" }, { id: "tags", label: "标签" }]} selected={tab} onSelect={navigate} />}
            {tab === "sections" && <SectionsPanel community={data} update={detail.setData} onDirty={setDirty} />}
            {__MOCK_MODE__ && tab === "tags" && <TagsPanel community={data} update={detail.setData} />}
            {active && (tab === "fields" || tab === "values" || tab === "boards") &&
              <CustomizationAdmin id={id} view={tab} onDirty={setDirty} boardDraft={boardDraft} setBoardDraft={setBoardDraft} onSelect={navigate} username={target}
                onBack={tab === "values" && target ? () => navigate("members", target) : undefined} />}
            {current === "policy" && <ModerationPolicyWorkspace id={id} showBlocked={tab === "blocked"} onDirty={setDirty}
              openSections={() => navigate("sections")} openQueue={scope => void leave(() => {
                review.current = { query: { status: "PENDING", page: 1, type: scope === "CLOUD" ? "FILE" : undefined } };
                setTab("moderation");
              })} />}
            {tab === "records" && <ManagementRecords read={records} />}
            {tab === "hooks" && <EventHooksPanel id={id} onDirty={setDirty} />}
            {tab === "statistics" && <StatisticsPanel communityId={id} />}
          </section>}
        </AdminRead>
      </div>
    </div>
  </main>;
}
