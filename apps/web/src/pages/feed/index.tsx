import { CommunityAnnouncements } from "./CommunityAnnouncements";
import { useRef, useState } from "react";
import Taro, { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { FileText, HardDrive, LayoutGrid, LoaderCircle, Megaphone, MessageSquare, MessagesSquare, PenLine, RotateCcw, Settings2, Trophy, Users } from "lucide-react";
import type { CommunityCardAction, CommunitySummary, Post } from "@perfectly/contracts";
import { AppHeader } from "@/components/AppHeader";
import { LiveCommunityCards } from "@/components/LiveCommunityCards";
import { themeAppearance, useLiveTheme } from "@/components/CommunityThemePreview";
import { CommunityBackground, CommunityCardRenderer } from "@/components/CommunityCardRenderer";
import { PostCard } from "@/components/PostCard";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { canManageCommunity, HOME_PATH, MY_COMMENTS_PATH, MY_POSTS_PATH, openLogin, SOCIAL_PATH } from "@/services/navigation";
import { communityManagementPath, managementAvailable } from "@/services/management";
import { driveAvailable } from "@/services/drive";
import { channelsAvailable } from "@/services/channels";
import { customizationAvailable } from "@/services/customization";
import { communityPosting } from "@/utils/community-posting";
import { useAuthStore } from "@/store/auth";
import { cardAccents } from "@/utils/community-cards";
import { CommunityDirectory, DirectoryFooter, useCommunityDirectory } from "./CommunityDirectory";
import { CommunityMembership } from "./CommunityMembership";
import { useCommunityFeed } from "./useCommunityFeed";
import { useCommunityMembership } from "./useCommunityMembership";
import "./index.css";

function routeId(value: string | undefined) {
  if (value === undefined) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}

export default function FeedPage() {
  const { params } = useRouter();
  const { user, token } = useAuthStore();
  const directory = useCommunityDirectory();
  const pageKey = params.pageKey === "announcements" ? "announcements" : "home";
  const feed = useCommunityFeed(routeId(params.communityId), routeId(params.sectionId), pageKey);
  const { community, sectionId, selection } = feed;
  const initialized = useRef(false);
  const [returnCount, setReturnCount] = useState(0);
  const [visible, setVisible] = useState(true);
  const { className: liveThemeClass, ...liveThemeAppearance } = themeAppearance(useLiveTheme(community?.id, returnCount));
  const membership = useCommunityMembership(community, user, token, returnCount, (id, submittedToken) => {
    if (selection.current.communityId === id && useAuthStore.getState().token === submittedToken) {
      void feed.loadCommunity(id, selection.current.sectionId, true);
    }
  });
  const firstCommunity = directory.result?.items[0];
  const currentSection = community?.sections.find(({ id }) => id === sectionId);
  const posting = communityPosting(user, community, membership.viewer);
  const canPost = posting.allowed;
  const canManageCards = canManageCommunity(user, community, membership.viewer);
  const theme = feed.cardPage?.schema?.theme;
  const accent = theme && cardAccents.includes(theme.accent) ? theme.accent : "forest";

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
    if (communityId !== null) void feed.loadCommunity(communityId, currentSectionId, Boolean(community));
  });
  useDidHide(() => setVisible(false));

  const selectCommunity = (id: number) => {
    if (selection.current.communityId === id && community && !feed.error) return;
    void feed.loadCommunity(id, null);
  };

  const openPublish = () => {
    if (!community || feed.sectionUnavailable) return;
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

  const handleCardAction = (action: CommunityCardAction) => {
    if (action === "browse-posts") {
      void Taro.pageScrollTo({ selector: "#community-posts", duration: 300 });
    } else if (action === "join-community") {
      const viewer = membership.viewer;
      if ((!user || viewer) && viewer?.membership?.status !== "APPROVED" &&
          viewer?.membership?.status !== "PENDING" && viewer?.joinRequest?.status !== "PENDING") {
        void membership.change("join");
      }
    } else {
      openPublish();
    }
  };

  const directoryItems: CommunitySummary[] = (directory.result?.items ?? []).map(
    (item) => item.id === community?.id ? community : item,
  );

  const hasTools = Boolean(
    community && (
      driveAvailable ||
      channelsAvailable ||
      customizationAvailable ||
      (managementAvailable && canManageCards) ||
      canManageCards ||
      pageKey === "announcements" ||
      !__MOCK_MODE__ ||
      feed.announcementsAvailable
    ),
  );
  const showRail = Boolean(hasTools || feed.cardPage);

  return (
    <PageFrame className="feed-page-frame">
      <div className="feed-shell">
        <AppHeader onPublish={openPublish} active={visible} />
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
          </aside>

          <main className="feed-main">
            {feed.error && !community ? (
              <div className="feed-content feed-content--state">
                <PageState
                  kind="error"
                  title={feed.error.unavailable ? "社区不存在或已停用" : "社区内容暂时没有加载出来"}
                  message={feed.error.unavailable ? undefined : feed.error.message}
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
            ) : feed.loading || (!community && !directory.result && !directory.error) ? (
              <div className="feed-content feed-content--state">
                <PageState kind="loading" message="正在加载社区" />
              </div>
            ) : community ? (
              <div className="feed-content">
                {feed.error ? (
                  <div className="feed-inline-error-wrap">
                    <div className="feed-inline-error" role="alert">
                      {feed.error.message}
                      <button type="button" className="secondary-button" onClick={() => void feed.loadCommunity(community.id, sectionId, true)}>
                        重试社区详情
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className={`community-hero card-page--${accent} ${liveThemeClass}`} {...liveThemeAppearance}>
                  {theme?.backgroundFileId ? <CommunityBackground key={theme.backgroundFileId} fileId={theme.backgroundFileId} /> : null}
                  <div className="community-hero__inner">
                    <div className="community-hero__copy">
                      <div className="community-hero__heading">
                        <h1 className="community-hero__title">{community.name}</h1>
                        {community.description ? <p className="community-hero__description">{community.description}</p> : null}
                      </div>
                      <div className="community-meta">
                        <div className="community-hero__stats">
                          <span className="community-stat"><strong>{community.memberCount}</strong> 位成员</span>
                          <span className="community-stat"><strong>{community.postCount}</strong> 篇帖子</span>
                        </div>
                        <div className="community-policy">
                          <span>{community.joinApprovalRequired ? "加入需审核" : "可直接加入"}</span>
                          <span>{community.memberPostingOnly ? "仅成员可发帖" : "登录后可发帖"}</span>
                        </div>
                      </div>
                    </div>
                    <div className="community-hero__actions">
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
                  </div>
                </div>

                {!__MOCK_MODE__ && <CommunityAnnouncements key={community.id} id={community.id} showEmpty={pageKey === "announcements"} />}

                <div className={`feed-columns${showRail ? " feed-columns--with-rail" : ""}`}>
                  <div className="feed-stream">
                    <div className="feed-toolbar">
                      <nav className="section-filter" aria-label="社区分区">
                        <button type="button" className="section-filter__item" aria-current={sectionId === null ? "true" : undefined}
                          onClick={() => feed.selectSection(null)}>
                          全部
                        </button>
                        {community.sections.map((section) => (
                          <button type="button" key={section.id} className="section-filter__item"
                            aria-current={sectionId === section.id ? "true" : undefined} onClick={() => feed.selectSection(section.id)}>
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
                        action={{ label: "返回社区主页", run: () => feed.selectSection(null) }} />
                    ) : (
                      <>
                        {currentSection ? (
                          <section className="section-overview" aria-label="分区介绍和发帖规则">
                            <h2>{community.name} / {currentSection.name}</h2>
                            {currentSection.description ? <p>{currentSection.description}</p> : null}
                            {currentSection.postingRules?.guidelines.length ? (
                              <ul>{currentSection.postingRules.guidelines.map((rule, index) => <li key={index}>{rule}</li>)}</ul>
                            ) : null}
                          </section>
                        ) : null}
                        <section id="community-posts" aria-label="帖子列表">
                          {feed.listLoading ? (
                            <PageState kind="loading" message="正在加载帖子" />
                          ) : feed.posts.length ? (
                            <>
                              <div className="post-list">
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
                        </section>
                      </>
                    )}
                  </div>

                  {showRail ? (
                    <aside className="feed-rail" aria-label="社区工具与卡片">
                      {hasTools ? (
                        <div className="community-hero__tools">
                          {driveAvailable ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `/pages/community-files/index?communityId=${community.id}` })}>
                              <span className="community-tool__icon" aria-hidden="true"><HardDrive size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">社区云盘</span>
                                <span className="community-tool__sub" aria-hidden="true">文件共享</span>
                              </span>
                            </button>
                          ) : null}
                          {channelsAvailable ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `/pages/channels/index?communityId=${community.id}` })}>
                              <span className="community-tool__icon" aria-hidden="true"><MessagesSquare size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">社区频道</span>
                                <span className="community-tool__sub" aria-hidden="true">文字与语音</span>
                              </span>
                            </button>
                          ) : null}
                          {customizationAvailable ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `/pages/customization/index?communityId=${community.id}` })}>
                              <span className="community-tool__icon" aria-hidden="true"><Trophy size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">社区排行榜</span>
                                <span className="community-tool__sub" aria-hidden="true">积分与资料</span>
                              </span>
                            </button>
                          ) : null}
                          {customizationAvailable && membership.viewer?.membership?.status === "APPROVED" ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `/pages/customization/index?communityId=${community.id}&mine=1` })}>
                              <span className="community-tool__icon" aria-hidden="true"><Users size={15} /></span>
                              <span className="community-tool__copy"><span className="community-tool__title">我的社区资料</span></span>
                            </button>
                          ) : null}
                          {(pageKey === "announcements" || !__MOCK_MODE__ || feed.announcementsAvailable) ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({
                                url: `/pages/feed/index?communityId=${community.id}&pageKey=${pageKey === "home" ? "announcements" : "home"}`,
                              })}>
                              <span className="community-tool__icon" aria-hidden="true"><Megaphone size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">{pageKey === "home" ? "社区公告页" : "社区首页"}</span>
                                <span className="community-tool__sub" aria-hidden="true">{pageKey === "home" ? "社区公告" : "返回主页"}</span>
                              </span>
                            </button>
                          ) : null}
                          {managementAvailable && canManageCards ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `${communityManagementPath}?communityId=${community.id}` })}>
                              <span className="community-tool__icon" aria-hidden="true"><Settings2 size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">社区管理</span>
                                <span className="community-tool__sub" aria-hidden="true">成员与审核</span>
                              </span>
                            </button>
                          ) : null}
                          {canManageCards ? (
                            <button type="button" className="secondary-button community-tool" onClick={() =>
                              void Taro.navigateTo({ url: `/pages/card-editor/index?communityId=${community.id}&pageKey=${pageKey}` })}>
                              <span className="community-tool__icon" aria-hidden="true"><LayoutGrid size={15} /></span>
                              <span className="community-tool__copy">
                                <span className="community-tool__title">管理卡片</span>
                                <span className="community-tool__sub" aria-hidden="true">编辑首页</span>
                              </span>
                            </button>
                          ) : null}
                        </div>
                      ) : null}

                      {feed.cardPage ? (
                        !__MOCK_MODE__ ? <LiveCommunityCards model={feed.cardPage} communityId={community.id} memberCount={community.memberCount} postCount={community.postCount}
                          memberView={canManageCards || membership.viewer?.membership?.status === "APPROVED"}
                          allowAction={(action) => {
                            if (action === "publish-post") return !feed.sectionUnavailable && (!user || canPost);
                            if (action === "join-community") return !user || (Boolean(membership.viewer) &&
                              membership.viewer?.membership?.status !== "APPROVED" && membership.viewer?.joinRequest?.status !== "PENDING");
                            return true;
                          }}
                          onAction={(action, params) => {
                            if (action === "view-post" && params.postId) void Taro.navigateTo({ url: `/pages/post-detail/index?id=${params.postId}` });
                            else if (action === "filter-posts" && params.sectionId) {
                              feed.selectSection(params.sectionId);
                              void Taro.pageScrollTo({ selector: "#community-posts", duration: 300 });
                            } else if (action === "publish-post" && params.sectionId) {
                              void Taro.navigateTo({ url: `/pages/publish/index?communityId=${community.id}&sectionId=${params.sectionId}` });
                            } else if (["join-community", "browse-posts", "publish-post"].includes(action)) handleCardAction(action);
                          }} />
                          : (
                          <CommunityCardRenderer
                            key={`${community.id}:${feed.cardPage.versionNo}`}
                            schema={feed.cardPage.schema}
                            memberCount={community.memberCount}
                            postCount={community.postCount}
                            onAction={handleCardAction}
                            dataContext={__MOCK_MODE__ ? { communityId: community.id, pageKey: feed.cardPage.pageKey,
                              versionNo: feed.cardPage.versionNo,
                              memberView: canManageCards || membership.viewer?.membership?.status === "APPROVED" } : undefined}
                            onPostDetail={(id) => void Taro.navigateTo({ url: `/pages/post-detail/index?id=${id}` })}
                            actionAvailable={(action) => {
                              if (action === "publish-post") return !feed.sectionUnavailable &&
                                Boolean(community.sections.length) && (!user || canPost);
                              if (action === "join-community") return !user || (Boolean(membership.viewer) &&
                                membership.viewer?.membership?.status !== "APPROVED" &&
                                membership.viewer?.membership?.status !== "PENDING" &&
                                membership.viewer?.joinRequest?.status !== "PENDING");
                              return true;
                            }}
                          />
                        )
                      ) : null}
                    </aside>
                  ) : null}
                </div>
              </div>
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
