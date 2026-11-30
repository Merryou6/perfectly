import { useEffect, useRef, useState } from "react";
import Taro, { useDidShow, useRouter } from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import {
  Check,
  Clock3,
  Hash,
  House,
  LoaderCircle,
  PenLine,
  RotateCcw,
  Settings2,
  Users,
} from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { CommunityCardRenderer } from "@/components/CommunityCardRenderer";
import { PostCard } from "@/components/PostCard";
import { request } from "@/services/request";
import { useAuthStore } from "@/store/auth";
import type {
  CommunityDetail,
  CommunityCardAction,
  CommunitySummary,
  CommunityViewerState,
  JoinCommunityResult,
  PageResult,
  Post,
  PublishedCommunityPage,
} from "@/types";
import "./index.css";

const POST_PAGE_SIZE = 20;

function postsPath(
  communityId: number,
  sectionId: number | null,
  page: number,
) {
  return `/posts?communityId=${communityId}${
    sectionId ? `&sectionId=${sectionId}` : ""
  }&page=${page}&pageSize=${POST_PAGE_SIZE}`;
}

function mergeUniquePosts(current: Post[], incoming: Post[]) {
  const seen = new Set<number>();
  return [...current, ...incoming].filter((post) => {
    if (seen.has(post.id)) return false;
    seen.add(post.id);
    return true;
  });
}

export default function FeedPage() {
  const router = useRouter();
  const initialCommunityId = Number(router.params.communityId || 0);
  const initialSectionId = Number(router.params.sectionId || 0);
  const { user, token, restoreSession } = useAuthStore();
  const [communities, setCommunities] = useState<CommunitySummary[]>([]);
  const [community, setCommunity] = useState<CommunityDetail | null>(null);
  const [selectedCommunityId, setSelectedCommunityId] = useState<number | null>(
    initialCommunityId > 0 ? initialCommunityId : null,
  );
  const [viewerState, setViewerState] = useState<CommunityViewerState | null>(null);
  const [cardPage, setCardPage] = useState<PublishedCommunityPage | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [activeSectionId, setActiveSectionId] = useState<number | null>(
    initialSectionId > 0 ? initialSectionId : null,
  );
  const [postPage, setPostPage] = useState(1);
  const [postTotal, setPostTotal] = useState(0);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [listLoading, setListLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [postError, setPostError] = useState("");
  const selectedCommunityIdRef = useRef<number | null>(
    initialCommunityId > 0 ? initialCommunityId : null,
  );
  const activeSectionIdRef = useRef<number | null>(
    initialSectionId > 0 ? initialSectionId : null,
  );
  const feedRequestIdRef = useRef(0);
  const bootstrapRequestIdRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const initialRouteConsumedRef = useRef(false);

  const selectCommunityContext = (communityId: number | null) => {
    selectedCommunityIdRef.current = communityId;
    setSelectedCommunityId(communityId);
  };

  const selectSectionContext = (sectionId: number | null) => {
    activeSectionIdRef.current = sectionId;
    setActiveSectionId(sectionId);
  };

  const resetPostList = (sectionId: number | null) => {
    selectSectionContext(sectionId);
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setPosts([]);
    setPostPage(1);
    setPostTotal(0);
    setHasMorePosts(false);
    setPostError("");
  };

  const applyFirstPostPage = (result: PageResult<Post>) => {
    setPosts(mergeUniquePosts([], result.items));
    setPostPage(result.page);
    setPostTotal(result.total);
    setHasMorePosts(
      result.items.length > 0 && result.page * result.pageSize < result.total,
    );
  };

  const loadCommunity = async (communityId: number, sectionId: number | null = null) => {
    const requestId = ++feedRequestIdRef.current;
    selectCommunityContext(communityId);
    resetPostList(sectionId);
    setLoading(true);
    setListLoading(false);
    setError("");
    setCommunity(null);
    setViewerState(null);
    setCardPage(null);
    try {
      const [detail, postResult, membershipState, publishedPage] = await Promise.all([
        request<CommunityDetail>({ path: `/communities/${communityId}` }),
        request<PageResult<Post>>({
          path: postsPath(communityId, sectionId, 1),
        }),
        token
          ? request<CommunityViewerState>({
              path: `/communities/${communityId}/me`,
              auth: true,
            }).catch(() => null)
          : Promise.resolve(null),
        request<PublishedCommunityPage | null>({
          path: `/communities/${communityId}/pages/home`,
        }),
      ]);
      if (requestId !== feedRequestIdRef.current) return;
      setCommunity(detail);
      setViewerState(membershipState);
      setCardPage(publishedPage);
      applyFirstPostPage(postResult);
    } catch (err) {
      if (requestId !== feedRequestIdRef.current) return;
      setError(err instanceof Error ? err.message : "社区内容加载失败");
    } finally {
      if (requestId === feedRequestIdRef.current) {
        setLoading(false);
      }
    }
  };

  const bootstrap = async () => {
    const requestId = ++bootstrapRequestIdRef.current;
    feedRequestIdRef.current += 1;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setLoading(true);
    setError("");
    try {
      const result = await request<PageResult<CommunitySummary>>({
        path: "/communities?page=1&pageSize=20",
      });
      if (requestId !== bootstrapRequestIdRef.current) return;
      setCommunities(result.items);
      const routeCommunityId = !initialRouteConsumedRef.current
        ? result.items.find((item) => item.id === initialCommunityId)?.id
        : undefined;
      initialRouteConsumedRef.current = true;
      const targetId =
        routeCommunityId ??
        result.items.find((item) => item.id === selectedCommunityIdRef.current)?.id ??
        result.items[0]?.id;
      if (!targetId) {
        selectCommunityContext(null);
        resetPostList(null);
        setCommunity(null);
        setLoading(false);
        return;
      }
      const targetSectionId =
        targetId === selectedCommunityIdRef.current
          ? activeSectionIdRef.current
          : routeCommunityId
            ? initialSectionId || null
            : null;
      await loadCommunity(targetId, targetSectionId);
    } catch (err) {
      if (requestId !== bootstrapRequestIdRef.current) return;
      setError(err instanceof Error ? err.message : "社区列表加载失败");
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) {
      void restoreSession();
    }
  }, [token, restoreSession]);

  useEffect(
    () => () => {
      feedRequestIdRef.current += 1;
      bootstrapRequestIdRef.current += 1;
      loadingMoreRef.current = false;
    },
    [],
  );

  useDidShow(() => {
    void bootstrap();
  });

  const selectCommunity = (communityId: number) => {
    if (communityId === selectedCommunityIdRef.current) return;
    void loadCommunity(communityId);
  };

  const loadFirstPostPage = async (sectionId: number | null) => {
    if (!community) return;
    const requestId = ++feedRequestIdRef.current;
    resetPostList(sectionId);
    setListLoading(true);
    try {
      const result = await request<PageResult<Post>>({
        path: postsPath(community.id, sectionId, 1),
      });
      if (requestId !== feedRequestIdRef.current) return;
      applyFirstPostPage(result);
    } catch (err) {
      if (requestId !== feedRequestIdRef.current) return;
      setPostError(err instanceof Error ? err.message : "帖子加载失败");
    } finally {
      if (requestId === feedRequestIdRef.current) {
        setListLoading(false);
      }
    }
  };

  const selectSection = (sectionId: number | null) => {
    if (!community || sectionId === activeSectionIdRef.current) return;
    void loadFirstPostPage(sectionId);
  };

  const loadMorePosts = async () => {
    if (
      !community ||
      !hasMorePosts ||
      loadingMoreRef.current ||
      listLoading
    ) {
      return;
    }

    const requestId = feedRequestIdRef.current;
    const nextPage = postPage + 1;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setPostError("");
    try {
      const result = await request<PageResult<Post>>({
        path: postsPath(community.id, activeSectionIdRef.current, nextPage),
      });
      if (requestId !== feedRequestIdRef.current) return;
      setPosts((current) => mergeUniquePosts(current, result.items));
      setPostPage(result.page);
      setPostTotal(result.total);
      setHasMorePosts(
        result.items.length > 0 && result.page * result.pageSize < result.total,
      );
    } catch (err) {
      if (requestId !== feedRequestIdRef.current) return;
      setPostError(err instanceof Error ? err.message : "更多帖子加载失败");
    } finally {
      if (requestId === feedRequestIdRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  };

  const joinCommunity = async () => {
    if (!community) return;
    if (!user || !token) {
      Taro.navigateTo({ url: "/pages/login/index" });
      return;
    }

    setJoining(true);
    try {
      const result = await request<JoinCommunityResult>({
        path: `/communities/${community.id}/join`,
        method: "POST",
        auth: true,
        data: {},
      });
      setViewerState(result);
      Taro.showToast({
        title:
          result.membership?.status === "APPROVED"
            ? "已加入社区"
            : "申请已提交，等待审核",
        icon: "none",
      });
      await loadCommunity(community.id, activeSectionId);
    } catch (err) {
      Taro.showToast({
        title: err instanceof Error ? err.message : "加入失败",
        icon: "none",
      });
    } finally {
      setJoining(false);
    }
  };

  const isMember = viewerState?.membership?.status === "APPROVED";
  const isPending = viewerState?.joinRequest?.status === "PENDING";
  const canPost =
    Boolean(community) &&
    (user?.role === "ADMIN" || !community?.memberPostingOnly || isMember);
  const canManageCards =
    Boolean(community) &&
    Boolean(user) &&
    (user?.role === "ADMIN" ||
      community?.ownerId === user?.id ||
      (viewerState?.membership?.role === "ADMIN" &&
        viewerState.membership.status === "APPROVED"));

  const openPublish = () => {
    if (!community) return;
    if (!user || !token) {
      Taro.navigateTo({ url: "/pages/login/index" });
      return;
    }
    if (!canPost) {
      Taro.showToast({ title: "加入社区后即可发布帖子", icon: "none" });
      return;
    }
    const sectionId = activeSectionId ?? community.sections[0]?.id;
    Taro.navigateTo({
      url: `/pages/publish/index?communityId=${community.id}${
        sectionId ? `&sectionId=${sectionId}` : ""
      }`,
    });
  };

  const openPost = (post: Post) => {
    Taro.navigateTo({ url: `/pages/post-detail/index?id=${post.id}` });
  };

  const openCardEditor = () => {
    if (!community) return;
    Taro.navigateTo({
      url: `/pages/card-editor/index?communityId=${community.id}&pageKey=home`,
    });
  };

  const handleCardAction = (action: CommunityCardAction) => {
    if (action === "browse-posts") {
      void Taro.pageScrollTo({ selector: "#community-posts", duration: 300 });
      return;
    }
    if (action === "join-community") {
      if (!isMember) void joinCommunity();
      return;
    }
    openPublish();
  };

  return (
    <View className="page-frame">
      <AppHeader />
      <View className="feed-shell">
        <View className="feed-layout">
          <View className="feed-sidebar">
            <View className="feed-nav">
              <View className="feed-nav__item feed-nav__item--active">
                <House size={18} />
                <Text>社区广场</Text>
              </View>
              <View className="feed-nav__item" onClick={openPublish}>
                <PenLine size={18} />
                <Text>发布帖子</Text>
              </View>
            </View>

            <View className="feed-sidebar__section">
              <Text className="feed-sidebar__eyebrow">我的社区</Text>
              <View className="community-nav">
                {communities.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`community-nav__item ${
                      item.id === selectedCommunityId
                        ? "community-nav__item--active"
                        : ""
                    }`}
                    onClick={() => selectCommunity(item.id)}
                  >
                    <View className="community-nav__mark">
                      <Hash size={14} />
                    </View>
                    <View className="community-nav__copy">
                      <Text className="community-nav__name">{item.name}</Text>
                      <Text className="community-nav__meta">
                        {item.memberCount} 位成员
                      </Text>
                    </View>
                  </button>
                ))}
              </View>
            </View>

            <View className="feed-sidebar__note">
              <Text className="feed-sidebar__eyebrow">当前阶段</Text>
              <Text className="feed-sidebar__copy">
                先跑通社区、分区和帖子的主流程。评论、媒体与审核会沿这套接口继续扩展。
              </Text>
            </View>
          </View>

          <View className="feed-main">
            <View className="community-mobile-switch">
              {communities.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={`community-chip ${
                    item.id === selectedCommunityId
                      ? "community-chip--active"
                      : ""
                  }`}
                  onClick={() => selectCommunity(item.id)}
                >
                  {item.name}
                </button>
              ))}
            </View>

            {error ? (
              <View className="feed-state">
                <Text className="feed-state__title">社区内容暂时没有加载出来</Text>
                <Text className="feed-state__copy">{error}</Text>
                <button type="button" className="secondary-button" onClick={bootstrap}>
                  <RotateCcw size={16} />
                  重试
                </button>
              </View>
            ) : loading && !community ? (
              <View className="feed-state feed-state--loading">
                <LoaderCircle className="spin" size={24} />
                <Text className="feed-state__copy">正在加载社区</Text>
              </View>
            ) : community ? (
              <>
                <View className="community-hero">
                  <View className="community-hero__copy">
                    <Text className="community-hero__eyebrow">COMMUNITY</Text>
                    <Text className="community-hero__title">{community.name}</Text>
                    <Text className="community-hero__description">
                      {community.description}
                    </Text>
                    <View className="community-hero__stats">
                      <View className="community-stat">
                        <Users size={15} />
                        <Text>{community.memberCount} 位成员</Text>
                      </View>
                      <View className="community-stat">
                        <Hash size={15} />
                        <Text>{community.postCount} 篇帖子</Text>
                      </View>
                    </View>
                  </View>

                  <View className="community-hero__actions">
                    {canManageCards ? (
                      <button
                        type="button"
                        className="secondary-button"
                        onClick={openCardEditor}
                      >
                        <Settings2 size={16} />
                        管理卡片
                      </button>
                    ) : null}
                    {isMember || user?.role === "ADMIN" ? (
                      <View className="community-membership">
                        <Check size={15} />
                        已加入
                      </View>
                    ) : isPending ? (
                      <button type="button" className="secondary-button" disabled>
                        <Clock3 size={16} />
                        审核中
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary-button"
                        onClick={joinCommunity}
                        disabled={joining}
                      >
                        {joining ? <LoaderCircle className="spin" size={16} /> : null}
                        {joining ? "处理中" : "加入社区"}
                      </button>
                    )}
                  </View>
                </View>

                {cardPage ? (
                  <CommunityCardRenderer
                    schema={cardPage.schema}
                    memberCount={community.memberCount}
                    postCount={community.postCount}
                    onAction={handleCardAction}
                  />
                ) : null}

                <View className="section-filter">
                  <button
                    type="button"
                    className={`section-filter__item ${
                      activeSectionId === null ? "section-filter__item--active" : ""
                    }`}
                    onClick={() => selectSection(null)}
                  >
                    全部
                  </button>
                  {community.sections.map((section) => (
                    <button
                      type="button"
                      key={section.id}
                      className={`section-filter__item ${
                        activeSectionId === section.id
                          ? "section-filter__item--active"
                          : ""
                      }`}
                      onClick={() => selectSection(section.id)}
                    >
                      {section.name}
                    </button>
                  ))}
                </View>

                <View className="compose-prompt" onClick={openPublish}>
                  <View className="compose-prompt__icon">
                    <PenLine size={18} />
                  </View>
                  <Text className="compose-prompt__text">
                    {!user
                      ? "登录后参与社区讨论"
                      : canPost
                        ? `${user.displayName}，在 ${community.name} 写点什么？`
                        : "加入社区后即可发布帖子"}
                  </Text>
                  <Text className="compose-prompt__action">
                    {canPost ? "发帖" : "了解权限"}
                  </Text>
                </View>

                <View id="community-posts" />
                {listLoading ? (
                  <View className="feed-state feed-state--loading">
                    <LoaderCircle className="spin" size={22} />
                    <Text className="feed-state__copy">正在加载帖子</Text>
                  </View>
                ) : posts.length ? (
                  <>
                    <View className="post-list">
                      {posts.map((post) => (
                        <PostCard key={post.id} post={post} onOpen={openPost} />
                      ))}
                    </View>
                    <View
                      className={`post-list-footer ${
                        postError ? "post-list-footer--error" : ""
                      }`}
                    >
                      {loadingMore ? (
                        <>
                          <LoaderCircle className="spin" size={18} />
                          <Text>正在加载更多帖子</Text>
                        </>
                      ) : postError ? (
                        <>
                          <Text className="post-list-footer__copy">{postError}</Text>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => void loadMorePosts()}
                          >
                            <RotateCcw size={15} />
                            重试
                          </button>
                        </>
                      ) : hasMorePosts ? (
                        <button
                          type="button"
                          className="secondary-button post-list-footer__more"
                          onClick={() => void loadMorePosts()}
                        >
                          加载更多
                        </button>
                      ) : (
                        <Text>已经到底，共 {postTotal} 篇帖子</Text>
                      )}
                    </View>
                  </>
                ) : postError ? (
                  <View className="feed-state">
                    <Text className="feed-state__title">帖子暂时没有加载出来</Text>
                    <Text className="feed-state__copy">{postError}</Text>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => void loadFirstPostPage(activeSectionIdRef.current)}
                    >
                      <RotateCcw size={16} />
                      重试
                    </button>
                  </View>
                ) : (
                  <View className="feed-state">
                    <Text className="feed-state__title">这个分区还没有帖子</Text>
                    <Text className="feed-state__copy">
                      换一个分区看看，或者留下第一篇内容。
                    </Text>
                    <button type="button" className="primary-button" onClick={openPublish}>
                      <PenLine size={16} />
                      发布帖子
                    </button>
                  </View>
                )}
              </>
            ) : (
              <View className="feed-state">
                <Text className="feed-state__title">还没有可浏览的社区</Text>
                <Text className="feed-state__copy">
                  运行种子数据后，这里会出现用于联调的社区和帖子。
                </Text>
              </View>
            )}
          </View>
        </View>
      </View>
    </View>
  );
}
