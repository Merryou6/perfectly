import { effectiveBlock } from "@/decoration/model";
import { DecorationPage } from "@/decoration/Page";
import { isSharedWallpaperScene, Surface, useMediaQuery } from "@/decoration/Surface";
import { themeColors } from "@/decoration/theme";
import { pageTheme, useNavigationTint } from "@/decoration/useNavigationTint";
import { isBuiltinWallpaper, useWallpaperStore } from "@/store/wallpaper";
import { useCommunityPresence } from "@/services/presence";
import { useEffect, useRef, useState } from "react";
import Taro, { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { FileText, HardDrive, LoaderCircle, MessageSquare, MessagesSquare, Palette, PenLine, RotateCcw, Settings2, Trophy, Users } from "lucide-react";
import type { DecorationTarget, CommunitySummary, Post } from "@perfectly/contracts";
import { AppHeader } from "@/components/AppHeader";
import { PostCard } from "@/components/PostCard";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { canManageCommunity, HOME_PATH, MY_COMMENTS_PATH, MY_POSTS_PATH, openLogin, SOCIAL_PATH } from "@/services/navigation";
import { communityManagementPath, managementAvailable } from "@/services/management";
import { communityPosting } from "@/utils/community-posting";
import { useAuthStore } from "@/store/auth";
import { CommunityDirectory, DirectoryFooter, useCommunityDirectory } from "./CommunityDirectory";
import { CommunityMembership } from "./CommunityMembership";
import { CommunityJoinGate } from "./CommunityJoinGate";
import { useCommunityFeed } from "./useCommunityFeed";
import { useCommunityMembership } from "./useCommunityMembership";
import "./index.css";
import { useWallpaper } from "./Wallpaper";
import { useRefraction } from "./useRefraction";

function routeId(value: string | undefined) {
  if (value === undefined) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export default function FeedPage() {
  const { params } = useRouter();
  const { user, token, loading: restoringSession } = useAuthStore();
  const directory = useCommunityDirectory();
  const feed = useCommunityFeed(routeId(params.communityId), routeId(params.sectionId),params.pageKey);
  const mobile = useMediaQuery("(max-width:640px)");
  const { community, sectionId, selection } = feed;
  const initialized = useRef(false);
  const [returnCount, setReturnCount] = useState(0);
  const [visible, setVisible] = useState(true);
  const [inForeground,setForeground] = useState(!document.hidden);
  const [checkingView,setCheckingView] = useState(false);
  const membership = useCommunityMembership(community, user, token, returnCount, (id, submittedToken) => {
    if (selection.current.communityId === id && useAuthStore.getState().token === submittedToken) {
      void feed.loadCommunity(id, selection.current.sectionId, true);
    }
  });
  const canRead = Boolean(community?.canReadContent && membership.viewer?.membership?.status === "APPROVED");
  const switching = feed.loading && !!community && community.id !== feed.selectedId && !!feed.view && canRead;
  const resolving = feed.loading || Boolean(community && user && !membership.viewer && !membership.error);
  const previousNav = useRef<string>();
  const authorized = visible && inForeground && !checkingView && !feed.error && !membership.error && canRead && !feed.view?.damaged && !feed.pageError && !!token;
  const pendingNav = resolving && visible && inForeground && !checkingView && !!token && previousNav.current === token &&
    !membership.error && community?.canReadContent!==false && !feed.error && !feed.pageError && !feed.view?.damaged;
  useEffect(()=>{
    if (!pendingNav) previousNav.current=authorized && feed.view ? token : undefined;
  },[authorized,token,pendingNav,feed.view]);
  const navigationRef = useNavigationTint(authorized && !pendingNav ? feed.view : undefined, {
    session:token,pending:pendingNav,discussion:feed.pageKey==="discussion",
  });
  const { wallpaper, picker } = useWallpaper();
  const setCommunityWallpaper = useWallpaperStore((state) => state.setCommunityWallpaper);
  const solid = useMediaQuery("(prefers-reduced-transparency: reduce), (forced-colors: active)");
  const prefersDark = useMediaQuery("(prefers-color-scheme: dark)");
  const published = Boolean(feed.view && feed.view.versionId !== null && canRead && !feed.view.damaged);
  const publishedMedia = feed.pageKey === "discussion" ? feed.view?.background.media : (feed.view?.page.background ?? feed.view?.background.media);
  const publishedBuiltin = published && isBuiltinWallpaper(publishedMedia?.builtin) ? publishedMedia!.builtin : null;
  const legacyPublishedGlass = published && wallpaper !== "plain" && !solid && feed.view?.theme.glass === 0 && feed.view?.theme.opacity === 100;
  const publishedGlass = published && !solid && ((feed.view?.theme.glass ?? 0) > 0 || legacyPublishedGlass);
  const effectiveWallpaper = wallpaper === "plain" ? "plain" : (publishedBuiltin ?? wallpaper);
  const showWallpaper = effectiveWallpaper !== "plain" && !solid;
  const surfaceDark = published && feed.view
    ? themeColors(pageTheme(feed.view, feed.pageKey === "discussion" || feed.view.damaged), prefersDark).dark
    : false;
  const sharedPublishedWallpaper = Boolean(
    visible && publishedGlass && publishedBuiltin && showWallpaper && feed.view &&
    isSharedWallpaperScene(feed.view.background, feed.pageKey === "discussion" ? undefined : feed.view.page.background),
  );
  useEffect(() => {
    if (!visible) return;
    setCommunityWallpaper(publishedBuiltin && showWallpaper ? publishedBuiltin : null);
    return () => setCommunityWallpaper(null);
  }, [visible, publishedBuiltin, showWallpaper, setCommunityWallpaper]);
  // Un-decorated communities inherit the personal Liquid Glass wallpaper;
  // published communities render their own full-bleed background and Liquid Glass cards.
  const glass = showWallpaper && feed.view?.versionId === null;
  useRefraction(navigationRef, visible && (showWallpaper || publishedGlass),
    (glass || publishedGlass) && canRead && !pendingNav
      ? community?.id + ":" + feed.pageKey + ":" + (sectionId ?? "") + ":" + (feed.view?.versionNo ?? 0) + ":" + (feed.view?.theme.glass ?? 0)
      : "");
  useCommunityPresence(canRead && !switching ? community?.id : undefined);
  const approved = membership.viewer?.membership?.status === "APPROVED";
  useEffect(() => {
    if (community && approved && !community.canReadContent) {
      void feed.loadCommunity(community.id, selection.current.sectionId, true);
    }
  }, [community?.id, approved, community?.canReadContent]);
  const firstCommunity = directory.result?.items[0];
  const currentSection = community?.sections.find(({ id }) => id === sectionId);
  const posting = communityPosting(user, community, membership.viewer);
  const canPost = posting.allowed;
  const canManageCards = canManageCommunity(user, community, membership.viewer);
  const {view,pageKey} = feed;

  const loadDirectory = async (page: number) => {
    const result = await directory.load(page);
    if (selection.current.communityId === null && result?.items.length) {
      void feed.loadCommunity(result.items[0].id, selection.current.sectionId);
    }
  };

  useDidShow(() => {
    setVisible(true);
    const { communityId, sectionId: currentSectionId } = selection.current;
    if (!initialized.current) {
      initialized.current = true;
      void loadDirectory(1);
      if (communityId !== null) void feed.loadCommunity(communityId, currentSectionId);
      return;
    }
    setReturnCount((count) => count + 1);
    // A hidden Taro page misses popstate. An explicit deep link can target a
    // different section, while a regular back action should keep loaded pages.
    const [path, query] = location.hash.slice(1).split("?");
    const target = new URLSearchParams(query);
    const id = routeId(target.get("communityId") ?? undefined);
    if (path === HOME_PATH && id !== null) {
      const section = routeId(target.get("sectionId") ?? undefined);
      const key = section !== null ? "discussion" : target.get("pageKey") || "";
      if (id !== communityId || section !== currentSectionId || key !== (selection.current.pageKey ?? "")) {
        void feed.loadCommunity(id, section, false, key);
        return;
      }
    }
    if (communityId !== null) {
      setCheckingView(true);
      void feed.loadCommunity(communityId, currentSectionId, Boolean(community)).finally(()=>setCheckingView(false));
    }
  });
  useDidHide(() => setVisible(false));

  useEffect(()=>{
    const change=()=>{
      setForeground(!document.hidden);
      const {communityId,sectionId}=selection.current;
      if(document.hidden || !visible || !token || communityId===null)return;
      setCheckingView(true);
      setReturnCount(count=>count+1);
      void feed.loadCommunity(communityId,sectionId,true).finally(()=>setCheckingView(false));
    };
    document.addEventListener("visibilitychange",change);
    return ()=>document.removeEventListener("visibilitychange",change);
  },[visible,token,feed.loadCommunity]);

  const selectCommunity = (id: number) => {
    if (selection.current.communityId === id && community && !feed.error) return;
    showPage(id);
  };

  const openPublish = () => {
    if (feed.loading || !community || !canRead || selection.current.communityId !== community.id || feed.sectionUnavailable) return;
    const target = currentSection ?? community.sections[0];
    if (!target) return;
    if (!user) {
      openLogin();
      return;
    }
    if (!canPost) {
      void Taro.showToast({
        title: posting.reason || "此社区暂不可发帖",
        icon: "none",
      });
      return;
    }
    void Taro.navigateTo({ url: `/pages/publish/index?communityId=${community.id}&sectionId=${target.id}` });
  };

  const openPost = (post: Post) => {
    void Taro.navigateTo({ url: `/pages/post-detail/index?id=${post.id}` });
  };

  const showPage = (id:number,key="",section:number|null=null,push=true)=>{
    const query = new URLSearchParams({communityId:String(id)});
    if (key) query.set("pageKey",key);
    if (section!==null) query.set("sectionId",String(section));
    const hash = "#"+HOME_PATH+"?"+query;
    if (push && hash!==location.hash) history.pushState({...history.state,decoration:true},"",hash);
    void feed.loadCommunity(id,section,false,key);
  };
  const showSection = (id:number|null) => { if(community) showPage(community.id,"discussion",id); };
  useEffect(()=>{
    if(!visible)return;
    const pop = ()=>{
      const [path,query] = location.hash.slice(1).split("?");
      if(path!==HOME_PATH)return;
      const params = new URLSearchParams(query);
      const target = Number(params.get("communityId")) || firstCommunity?.id;
      if(target)showPage(target,params.get("pageKey")??"",Number(params.get("sectionId"))||null,false);
    };
    window.addEventListener("popstate",pop);
    return ()=>window.removeEventListener("popstate",pop);
  },[visible,firstCommunity?.id]);
  const onTarget = (t:DecorationTarget)=>{
    if(!community || selection.current.communityId!==community.id || !canRead) return;
    const id=community.id;
    const go = (path:string,extra="")=>void Taro.navigateTo({url:"/pages/"+path+"/index?communityId="+id+extra});
    switch(t.type){
      case "page":return showPage(id,t.pageKey);
      case "discussion":return showSection(null);
      case "section":return showSection(t.id);
      case "post":return void Taro.navigateTo({url:"/pages/post-detail/index?id="+t.id});
      case "publish":return openPublish();
      case "refresh":return setReturnCount(n=>n+1);
      case "drive":return go("community-files");
      case "channel":case "channels":return go("channels",t.type==="channel" ? "&channelId="+t.id : "");
      case "leaderboard":case "leaderboards":return go("customization",t.type==="leaderboard" ? "&leaderboardId="+t.id : "");
      case "external":if(/^https?:\/\//i.test(t.url)) window.open(t.url,"_blank","noopener,noreferrer");
    }
  };

  const directoryItems: CommunitySummary[] = (directory.result?.items ?? []).map(
    (item) => item.id === community?.id ? community : item,
  );

  const destination = directoryItems.find(item=>item.id===feed.selectedId)?.name;
  const discussion = pageKey === "discussion" || view?.damaged;
  const list = community && <section id="community-posts" aria-label="帖子列表">
                          {feed.listLoading ? (
                            <PageState kind="loading" message="正在加载帖子" />
                          ) : feed.posts.length ? (
                            <>
                              <div className={"post-list dc-list-"+((sectionId && view?.sectionOverrides[sectionId]?.list)??view?.postDefaults.list??"summary")}>
                                {feed.posts.map((post) => <PostCard key={post.id} post={post} onOpen={openPost} active={visible} />)}
                              </div>
                              <div className={`post-list-footer ${feed.postError ? "post-list-footer--error" : ""}`}>
                                {feed.loadingMore ? (
                                  <span role="status"><LoaderCircle className="spin" size={18} />正在加载更多帖子</span>
                                ) : feed.postError ? (
                                  <>
                                    <span className="post-list-footer__copy" role="alert">{feed.postError}</span>
                                    <button type="button" className="secondary-button"
                                      onClick={feed.refreshFailed ? feed.retryPosts : () => void feed.loadMore()}>
                                      <RotateCcw size={15} />重试
                                    </button>
                                  </>
                                ) : feed.hasMorePosts ? (
                                  <button type="button" className="secondary-button post-list-footer__more" onClick={() => void feed.loadMore()}>
                                    加载更多
                                  </button>
                                ) : <span>已经到底，共 {feed.postTotal} 篇帖子</span>}
                              </div>
                            </>
                          ) : feed.postError ? (
                            <PageState kind="error" title="帖子暂时没有加载出来" message={feed.postError} retry={feed.retryPosts} />
                          ) : (
                            <PageState kind="empty" title={sectionId === null ? "这个社区还没有帖子" : "这个分区还没有帖子"}
                              action={canPost && community.sections.length ? { label: "发布首帖", run: openPublish } : undefined} />
                          )}
                        </section>;
  const discussionVisible = view?.page.order.some(id => {
    const block = effectiveBlock(view.page, id, mobile);
    if (block.enabled === false) return false;
    if (block.type === "button") return block.props?.target?.type === "discussion";
    const menu=block.type === "shortcuts" || block.type === "links";
    if (!menu && !(block.type === "cover" && block.props?.navigation)) return false;
    const links = menu && block.props?.source === "custom" ? block.props.links : view.navigation;
    return links?.some(link => !link.hidden && link.target.type === "discussion");
  });
  const toolbar = community && <div className="dc-actions">
    {!feed.sectionUnavailable && (discussion || view?.page.pageKey!==view?.homePageKey || !discussionVisible) && <button className="secondary-button" onClick={()=>discussion || view?.page.pageKey!==view?.homePageKey ? showPage(community.id) : showSection(null)}>
      {discussion || view?.page.pageKey!==view?.homePageKey ? "返回社区主页" : "全部讨论"}
    </button>}
    {!discussion && community.sections.length>0 && <button className="compose-prompt" disabled={!canPost} onClick={openPublish}><PenLine size={14}/>{canPost ? "发布帖子" : posting.reason}</button>}
    <button type="button" className="secondary-button dc-profile" onClick={()=>void Taro.navigateTo({url:"/pages/customization/index?communityId="+community.id+"&mine=1"})}>我的社区资料</button>
    <div className="community-hero__actions">
                      {managementAvailable && canManageCards && <button type="button" className="secondary-button" onClick={() =>
                        void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${community.id}` })}>
                        <Settings2 size={15} aria-hidden="true" />社区管理
                      </button>}
                      <CommunityMembership
                        signedIn={Boolean(user)}
                        requiresApproval={community.joinApprovalRequired}
                        viewer={membership.viewer}
                        pending={membership.pending}
                        error={membership.error}
                        actionError={membership.actionError}
                        retry={() => void membership.load()}
                        join={() => void membership.change("join")}
                        leave={() => void membership.change("leave")}
                      />
                    </div>
  </div>;
  return (
    <PageFrame className="feed-page-frame">
      <div
        className="feed-shell"
        data-wallpaper={showWallpaper ? effectiveWallpaper : "plain"}
        data-surface-mode={surfaceDark ? "dark" : "light"}
        ref={navigationRef}
      >
        <div className="feed-wallpaper" aria-hidden="true" />
        <AppHeader onPublish={canRead || pendingNav ? openPublish : undefined} active={visible} />
        <div className="feed-layout">
          <aside className="feed-sidebar">
            {user ? (
              <nav className="sidebar-personal" aria-label="我的导航" aria-hidden={!visible || undefined}>
                <p className="feed-sidebar__eyebrow">我的</p>
                <button
                  type="button"
                  className="sidebar-personal__item"
                  tabIndex={visible ? undefined : -1}
                  onClick={() => void Taro.navigateTo({ url: `${SOCIAL_PATH}?tab=friends` })}
                >
                  <Users size={15} aria-hidden="true" />
                  <span>我的好友</span>
                </button>
                <button
                  type="button"
                  className="sidebar-personal__item"
                  tabIndex={visible ? undefined : -1}
                  onClick={() => void Taro.navigateTo({ url: MY_POSTS_PATH })}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span>发帖记录</span>
                </button>
                <button
                  type="button"
                  className="sidebar-personal__item"
                  tabIndex={visible ? undefined : -1}
                  onClick={() => void Taro.navigateTo({ url: MY_COMMENTS_PATH })}
                >
                  <MessageSquare size={15} aria-hidden="true" />
                  <span>评论记录</span>
                </button>
              </nav>
            ) : null}
            <CommunityDirectory
              items={directoryItems}
              selectedId={feed.selectedId}
              onSelect={selectCommunity}
              footer={<DirectoryFooter directory={directory} onLoad={(page) => void loadDirectory(page)} />}
            />
            {published ? (
              managementAvailable && canManageCards && community ? (
                <button
                  type="button"
                  className="sidebar-decoration-link"
                  onClick={() => void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${community.id}&tab=decoration` })}
                >
                  <Palette size={15} aria-hidden="true" />
                  <span>社区装修 · 壁纸与风格</span>
                </button>
              ) : null
            ) : picker}
          </aside>

          <main className="feed-main" aria-busy={switching} ref={el=>{if(el)el.inert=switching;}}>
            {feed.error && !community ? (
              <div className="feed-content feed-content--state">
                <PageState
                  kind="error"
                  title={feed.error.unavailable ? "社区不存在或已停用" : "社区内容暂时没有加载出来"}
                  message={[destination,feed.error.unavailable ? undefined : feed.error.message].filter(Boolean).join(" · ")}
                  retry={!feed.error.unavailable ? () => {
                    const { communityId, sectionId: targetSection } = selection.current;
                    if (communityId !== null) void feed.loadCommunity(communityId, targetSection);
                  } : undefined}
                  action={{
                    label: "返回社区广场",
                    run: () => {
                      if (firstCommunity && firstCommunity.id !== feed.selectedId) selectCommunity(firstCommunity.id);
                      else void Taro.reLaunch({ url: HOME_PATH });
                    },
                  }}
                />
              </div>
            ) : restoringSession || (feed.loading && !switching) || (!community && !directory.result && !directory.error) ||
              (community && user && !membership.viewer && !membership.error) ? (
              <div className="feed-content feed-content--state">
                <PageState kind="loading" message="正在加载社区" />
              </div>
            ) : community && !canRead ? (
              <div className="feed-content">
                {membership.viewer?.membership?.status === "APPROVED"
                  ? feed.error ? <PageState kind="error" title="社区内容暂时没有加载出来" message={feed.error.message}
                    retry={() => void feed.loadCommunity(community.id, sectionId, true)} />
                    : <PageState kind="loading" message="正在加载社区" />
                  : <CommunityJoinGate key={community.id} community={community} signedIn={Boolean(user)} membership={membership} />}
              </div>
            ) : community && view ? (
              <Surface extraClass={glass ? "feed-default" : ""}
                sharedWallpaper={sharedPublishedWallpaper}
                legacyLiquidGlass={legacyPublishedGlass}
                appearance={{...view, theme:glass ? {...pageTheme(view,discussion), mode:"LIGHT"} : pageTheme(view,discussion)}} mobile={mobile} active={visible && !switching} media={discussion ? undefined : view.page.background}>
                {feed.error && <PageState kind="error" title={feed.error.message} retry={()=>void feed.loadCommunity(community.id,sectionId,true)}/>}
                {discussion ? <div className="dc-page feed-discussion">{toolbar}<div className="dc-block feed-discussion__head"><h1 className="community-hero__title">{community.name}</h1>
                <div className="feed-toolbar">
                      <nav className="section-filter" aria-label="社区分区">
                        <button type="button" className="section-filter__item" aria-current={sectionId === null ? "true" : undefined}
                          onClick={() => showSection(null)}>
                          全部
                        </button>
                        {community.sections.map((section) => (
                          <button type="button" key={section.id} className="section-filter__item"
                            aria-current={sectionId === section.id ? "true" : undefined} onClick={() => showSection(section.id)}>
                            {section.name}
                          </button>
                        ))}
                      </nav>
                      {!feed.sectionUnavailable && community.sections.length ? (
                        <button type="button" className="compose-prompt" disabled={Boolean(user && !canPost)} onClick={openPublish}>
                          <span className="compose-prompt__icon"><PenLine size={14} aria-hidden="true" /></span>
                          <span className="compose-prompt__text">
                            {!user ? "登录后参与社区讨论" : canPost ? "发布帖子" : posting.reason || "此社区暂不可发帖"}
                          </span>
                        </button>
                      ) : null}
                    </div>

                    {feed.sectionUnavailable ? (
                      <PageState kind="error" title="分区不存在或已停用"
                        action={{ label: "返回社区主页", run: () => showPage(community.id) }} />
                    ) : currentSection ? (
                      <section className="section-overview" aria-label="分区介绍和发帖规则">
                        <h2>{community.name} / {currentSection.name}</h2>
                        {currentSection.description ? <p>{currentSection.description}</p> : null}
                        {currentSection.postingRules?.guidelines.length ? (
                          <ul>{currentSection.postingRules.guidelines.map((rule, index) => <li key={index}>{rule}</li>)}</ul>
                        ) : null}
                      </section>
                    ) : null}
                </div>{!feed.sectionUnavailable ? <section className="dc-block dc-block-post-list">{list}</section> : null}</div> : <DecorationPage key={community.id+":"+view.page.pageKey+":"+view.versionNo} community={community} view={view}
                  mobile={mobile} active={visible && !switching} refresh={returnCount} actions={toolbar} onTarget={onTarget}
                  onSection={showSection} section={sectionId} defaultList={view.versionId===null ? list : undefined}
                  onExpired={()=>void feed.loadCommunity(community.id,sectionId,true)}/>}
              </Surface>
            ) : community ? (
              <div className="feed-content feed-content--state">{feed.pageError ? <PageState kind="error" title={feed.pageError} message={destination} retry={()=>void feed.loadCommunity(community.id,sectionId)} action={{label:"返回社区主页",run:()=>showPage(community.id)}}/> : <PageState kind="loading" message="正在加载社区"/>}</div>
            ) : directory.result ? (
              <div className="feed-content feed-content--state">
                <PageState kind="empty" title="还没有可浏览的社区" />
              </div>
            ) : (
              <div className="feed-content feed-content--state">
                <PageState kind="error" title="暂时无法读取社区列表" />
              </div>
            )}
          </main>
        </div>
      </div>
    </PageFrame>
  );
}
