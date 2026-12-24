import { CommunitySurface } from "@/decoration/CommunitySurface";
import { useCommunityPresence } from "@/services/presence";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Taro, { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LiveAttachment } from "@/components/media/LivePostMedia";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { postsApi, postExtensionsApi, interactionsAvailable, communitiesApi } from "@/services/api";
import type { CommunitySummary } from "@perfectly/contracts";
import { CommunityJoinGate } from "@/pages/feed/CommunityJoinGate";
import { useCommunityMembership } from "@/pages/feed/useCommunityMembership";
import { backOrHome, confirmAction, openMemberProfile, openRouteLogin, useSignedInRoute } from "@/services/navigation";
import { customizationApi, customizationAvailable } from "@/services/customization";
import { ApiError } from "@/services/transport";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { PostTags } from "@/components/PostTags";
import { SessionState } from "@/components/SessionState";
import { useAuthStore } from "@/store/auth";
import type { Post } from "@/types";
import { fullDate } from "@/utils/date";
import { postRestriction } from "@/utils/posts";
import { PostInteractions } from "./PostInteractions";
import "./index.css";

function AuthorCommunityProfile({ communityId, userId }: { communityId: number; userId: number }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void customizationApi.profileCard(communityId, userId, controller.signal).then((profile) => {
      if (!controller.signal.aborted) setAvailable(profile.fields.length > 0);
    }, () => {});
    return () => controller.abort();
  }, [communityId, userId]);
  return available ? <button type="button" data-leave-post className="secondary-button detail-author__card" onClick={() =>
    void Taro.navigateTo({ url: `/pages/customization/index?communityId=${communityId}&userId=${userId}` })}>社区资料卡片</button> : null;
}

export default function PostDetailPage() {
  const router = useRouter();
  // The auth store can refresh this hidden page while Taro is still on the login route.
  const [params] = useState(() => ({ ...router.params }));
  const token = useAuthStore((state) => state.token);
  const id = Number(params.id);
  return params.mine === "1"
    ? <OwnPostDetail key={`${id}:${token}`} id={id} params={params} />
    : <PostDetail key={`${id}:${token}`} id={id} token={token} showComments={params.comments === "1"} />;
}

function OwnPostDetail({ id, params }: { id: number; params: ReturnType<typeof useRouter>["params"] }) {
  const signedIn = useSignedInRoute("/pages/post-detail/index", params);
  const token = useAuthStore((state) => state.token);
  return signedIn ? <PostDetail id={id} token={token} own /> : <SessionState allowSwitch />;
}

function PostJoinGate({ communityId, postId, showComments, onJoined }: {
  communityId: number; postId: number; showComments: boolean; onJoined: () => void;
}) {
  const { user, token } = useAuthStore();
  const [community, setCommunity] = useState<CommunitySummary | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const membership = useCommunityMembership(community, user, token, attempt, () => {});
  useEffect(() => {
    let active = true;
    void communitiesApi.get(communityId).then((result) => {
      if (active) setCommunity(result);
    }, (failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : "社区资料加载失败");
    });
    return () => { active = false; };
  }, [communityId, attempt]);

  const approved = membership.viewer?.membership?.status === "APPROVED";
  useEffect(() => {
    if (approved) onJoined();
  }, [approved]);

  if (error) return <PageState kind="error" title="社区资料加载失败" message={error} retry={() => {
    setError("");
    setAttempt((value) => value + 1);
  }} />;
  return community && !approved ? <CommunityJoinGate community={community} signedIn={Boolean(user)} membership={membership}
    onLogin={() => openRouteLogin("/pages/post-detail/index", { id: String(postId), ...(showComments ? { comments: "1" } : {}) })} />
    : <PageState kind="loading" message="正在打开这篇帖子" />;
}

function PostDetail({ id, token, own = false, showComments = false }: {
  id: number; token: string; own?: boolean; showComments?: boolean;
}) {
  const { user, loading: restoringSession } = useAuthStore();
  const [post, setPost] = useState<Post | null>(null);
  useCommunityPresence(own ? undefined : post?.community.id);
  const [visitId] = useState(() => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [denied, setDenied] = useState(false);
  const [gatedCommunityId, setGatedCommunityId] = useState<number>();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [visible, setVisible] = useState(true);
  const reading = useRef({ pages: new Map<number, number>(), expanded: new Set<number>(), jump: showComments });
  const layout = useRef<HTMLDivElement>(null);
  const resumeTop = useRef<number>();
  const request = useRef<AbortController>();
  const deletion = useRef<AbortController>();
  const sameSession = () => token === useAuthStore.getState().token;
  const current = (controller: AbortController) => !controller.signal.aborted && sameSession();

  const loadPost = async () => {
    request.current?.abort();
    if (!sameSession()) return;
    const controller = new AbortController();
    request.current = controller;
    setPost(null);
    if (!Number.isSafeInteger(id) || id < 1) {
      setError("帖子不存在");
      setUnavailable(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setUnavailable(false);
    setDenied(false);
    setGatedCommunityId(undefined);
    try {
      const result = own ? await postExtensionsApi.ownDetail(id, controller.signal) : await postsApi.get(id, controller.signal, visitId);
      if (!current(controller)) return;
      if (!own && result.status !== "PUBLISHED") {
        setPost(null);
        setUnavailable(true);
        setError("帖子当前不可访问");
        return;
      }
      setPost(result);
    } catch (err) {
      if (!current(controller)) return;
      setPost(null);
      setUnavailable(err instanceof ApiError && err.statusCode === 404);
      setDenied(err instanceof ApiError && err.statusCode === 403);
      if (err instanceof ApiError) setGatedCommunityId(err.communityAccessRequired?.communityId);
      setError(err instanceof Error ? err.message : "帖子加载失败");
    } finally {
      if (current(controller)) setLoading(false);
      if (request.current === controller) request.current = undefined;
    }
  };

  useDidShow(() => setVisible(true));
  useDidHide(() => {
    resumeTop.current = layout.current?.closest(".taro_page")?.scrollTop;
    setVisible(false);
    setPost(null);
    setLoading(true);
    request.current?.abort();
    deletion.current?.abort();
  });
  useLayoutEffect(() => () => {
    request.current?.abort();
    deletion.current?.abort();
  }, []);
  useEffect(() => {
    if (visible && !restoringSession) void loadPost();
    return () => { request.current?.abort(); };
  }, [visible, restoringSession, id, own, token]);

  // The article and replies are verified again before restoring the reading position.
  useLayoutEffect(() => {
    const node = layout.current;
    const scroller = node?.closest(".taro_page");
    const top = resumeTop.current;
    if (!visible || !post || !node || !scroller || !top) return;
    const controller = new AbortController();
    const stop = () => {
      controller.abort();
      observer.disconnect();
    };
    const restore = () => {
      scroller.scrollTop = top;
      if (scroller.scrollTop >= top - 1) stop();
    };
    const observer = new ResizeObserver(restore);
    for (const event of ["wheel", "pointerdown", "keydown"]) {
      scroller.addEventListener(event, stop, { signal: controller.signal });
    }
    observer.observe(node);
    restore();
    return stop;
  }, [post, visible]);

  const owner = Boolean(post && user?.id === post.author.id);
  const restriction = post ? postRestriction(post) : "";
  const canEdit = visible && !restoringSession && owner && !restriction && !loading && !error;

  const removePost = async () => {
    if (!post || !canEdit || deletion.current || !sameSession()) return;
    const controller = new AbortController();
    deletion.current = controller;
    setDeleting(true);
    setDeleteError("");
    try {
      const confirmed = await confirmAction({
        title: "删除帖子",
        content: "《" + (post.title || "帖子 #" + post.id) + "》删除后无法恢复，确定继续吗？",
        confirmText: "删除",
        confirmColor: "#D70015",
      });
      if (!confirmed || !current(controller)) return;
      await postsApi.remove(post.id, controller.signal);
      if (!current(controller)) return;
      setPost(null);
      setUnavailable(true);
      setError("帖子已删除");
      Taro.showToast({ title: "帖子已删除", icon: "none" });
      backOrHome();
    } catch (err) {
      if (current(controller)) setDeleteError(err instanceof Error ? err.message : "删除失败");
    } finally {
      if (deletion.current === controller) {
        deletion.current = undefined;
        if (sameSession()) setDeleting(false);
      }
    }
  };

  return (
    <CommunitySurface id={post?.community.id} section={post?.section.id} detail>
    <PageFrame className="detail-page">
      <View className="detail-topbar">
        <View className="detail-topbar__inner">
          <button type="button" data-leave-post className="detail-nav-btn raised-surface" onClick={backOrHome} aria-label="返回">
            <ArrowLeft size={17} aria-hidden="true" />
            <span className="detail-btn-label">返回</span>
          </button>
          <Text className="detail-topbar__title">帖子详情</Text>
          {post && canEdit ? (
            <View className="detail-actions raised-surface">
              <button
                type="button"
                data-leave-post className="detail-action-btn"
                onClick={() => Taro.navigateTo({ url: `/pages/publish/index?id=${post.id}&returnToDetail=1` })}
                aria-label="编辑帖子"
                disabled={deleting}
              >
                <Pencil size={16} aria-hidden="true" />
                <span className="detail-btn-label">编辑帖子</span>
              </button>
              <span className="detail-actions__sep" aria-hidden="true" />
              <button
                type="button"
                className="detail-action-btn detail-delete"
                onClick={removePost}
                disabled={deleting}
                aria-label="删除帖子"
              >
                <Trash2 size={16} aria-hidden="true" />
                <span className="detail-btn-label">删除帖子</span>
              </button>
            </View>
          ) : (
            <View className="detail-topbar__spacer" />
          )}
        </View>
      </View>

      <div className="detail-layout" ref={layout}>
        {loading || restoringSession || !visible ? (
          <PageState kind="loading" message="正在打开这篇帖子" />
        ) : gatedCommunityId !== undefined ? (
          <PostJoinGate key={gatedCommunityId} communityId={gatedCommunityId} postId={id} showComments={showComments} onJoined={() => void loadPost()} />
        ) : error || !post ? (
          <PageState kind="error" title={denied ? "帖子访问被拒绝" : unavailable ? "帖子不可访问" : "帖子暂时没有加载出来"}
            message={error} retry={unavailable ? undefined : loadPost}
            action={{ label: "返回浏览", run: backOrHome }} />
        ) : (
          <>
            <View className="detail-article">
              <View className="detail-author"><span className="dc-floor">1楼</span>
                <button data-leave-post className="detail-author__avatar" type="button" aria-label={"查看 " + post.author.displayName + " 的个人主页"}
                  onClick={() => openMemberProfile(post.author.id)}>
                  <Avatar name={post.author.displayName} src={post.author.avatarUrl} fileId={post.author.avatarFileId} active={visible} size="medium" />
                </button>
                <View className="detail-author__copy">
                  <button type="button" data-leave-post className="text-button detail-author__name" onClick={() => openMemberProfile(post.author.id)}>
                    {post.author.displayName}
                  </button>
                  <Text className="detail-author__meta">@{post.author.username}
                    <Text className="detail-date">{fullDate(post.createdAt)}</Text>
                    <Text className="detail-context">
                      <Text className="detail-context__community">{post.community.name}</Text>
                      <Text aria-hidden="true"> / </Text>
                      <Text>{post.section.name}{post.section.status === "ARCHIVED" ? "（已归档）" : ""}</Text>
                    </Text>
                  </Text>
                </View>
                {customizationAvailable ? <AuthorCommunityProfile key={post.id} communityId={post.community.id} userId={post.author.id} /> : null}
              </View>
              {post.title ? <h1 className="detail-title">{post.title}</h1> : null}

              {owner && restriction ? <p className="detail-restriction">{restriction}</p> : null}
              {own && post.moderation ? <p className="detail-restriction">{post.moderation.reason}</p> : null}
              {post.tags?.length ? <div className="detail-tags"><PostTags tags={post.tags} /></div> : null}
              {deleteError ? <p className="form-error" role="alert">{deleteError}</p> : null}
              {post.body ? <Text className="detail-content">{post.body}</Text> : null}
              {post.liveAttachments?.length ? (
                <section className="post-attachments detail-attachments" aria-label="帖子附件">
                  {post.liveAttachments.map((file) => <LiveAttachment key={file.id} file={file} />)}
                </section>
              ) : null}
              {post.attachments?.length ? (
                <section className="post-attachments detail-attachments" aria-label="帖子附件">
                  {post.attachments.map(({ fileId, altText, file }) =>
                    <MediaAttachment key={fileId} file={file} altText={altText} active={visible} />,
                  )}
                </section>
              ) : null}
            </View>
            {interactionsAvailable && visible && post.status === "PUBLISHED" && !restoringSession ? (
              <PostInteractions reading={reading.current} key={`${post.id}:${token}`} post={post} />
            ) : null}
          </>
        )}
      </div>
    </PageFrame>
    </CommunitySurface>
  );
}
