import { useEffect, useRef, useState } from "react";
import Taro, { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { postsApi, postExtensionsApi, postExtensionsAvailable } from "@/services/api";
import { backOrHome, confirmAction, openPublicProfile, useSignedInRoute } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { customizationAvailable } from "@/services/customization";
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

export default function PostDetailPage() {
  const { params } = useRouter();
  return postExtensionsAvailable && params.mine === "1"
    ? <OwnPostDetail id={Number(params.id)} params={params} />
    : <PostDetail id={Number(params.id)} showComments={params.comments === "1"} />;
}

function OwnPostDetail({ id, params }: { id: number; params: ReturnType<typeof useRouter>["params"] }) {
  const signedIn = useSignedInRoute("/pages/post-detail/index", params);
  const userId = useAuthStore((state) => state.user?.id);
  return signedIn ? <PostDetail key={userId} id={id} own /> : <SessionState allowSwitch />;
}

function PostDetail({ id, own = false, showComments = false }: { id: number; own?: boolean; showComments?: boolean }) {
  const { user, token, loading: restoringSession } = useAuthStore();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [denied, setDenied] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [visible, setVisible] = useState(true);
  const requestId = useRef(0);
  const deleteInProgress = useRef(false);

  const loadPost = async () => {
    const request = ++requestId.current;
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
    try {
      const result = own ? await postExtensionsApi.ownDetail(id) : await postsApi.get(id);
      if (request !== requestId.current) return;
      if (!own && result.status !== "PUBLISHED") {
        setPost(null);
        setUnavailable(true);
        setError("帖子当前不可访问");
        return;
      }
      setPost(result);
    } catch (err) {
      if (request !== requestId.current) return;
      setPost(null);
      setUnavailable(err instanceof ApiError && err.statusCode === 404);
      setDenied(err instanceof ApiError && err.statusCode === 403);
      setError(err instanceof Error ? err.message : "帖子加载失败");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  };

  useDidShow(() => setVisible(true));
  useDidHide(() => {
    setVisible(false);
    requestId.current += 1;
  });
  useEffect(() => {
    if (visible) void loadPost();
    return () => { requestId.current += 1; };
  }, [visible, id, own, __MOCK_MODE__ ? token : ""]);

  const owner = Boolean(post && user?.id === post.author.id);
  const restriction = post ? postRestriction(post) : "";
  const canEdit = owner && !restriction && !loading && !error;

  const removePost = async () => {
    if (!post || !canEdit || deleteInProgress.current) return;
    deleteInProgress.current = true;
    setDeleting(true);
    setDeleteError("");
    try {
      const confirmed = await confirmAction({
        title: "删除帖子",
        content: "删除后无法恢复，确定继续吗？",
        confirmText: "删除",
        confirmColor: "#B94D31",
      });
      if (!confirmed || token !== useAuthStore.getState().token) return;
      await postsApi.remove(post.id);
      if (token !== useAuthStore.getState().token) return;
      setPost(null);
      setUnavailable(true);
      setError("帖子已删除");
      Taro.showToast({ title: "帖子已删除", icon: "none" });
      backOrHome();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "删除失败");
    } finally {
      deleteInProgress.current = false;
      setDeleting(false);
    }
  };

  return (
    <PageFrame className="detail-page">
      <View className="detail-topbar">
        <button type="button" className="icon-button" onClick={backOrHome} aria-label="返回">
          <ArrowLeft size={18} />
        </button>
        <Text className="detail-topbar__title">帖子详情</Text>
        {post && canEdit ? (
          <View className="detail-actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => Taro.navigateTo({ url: `/pages/publish/index?id=${post.id}&returnToDetail=1` })}
              aria-label="编辑帖子"
              disabled={deleting}
            >
              <Pencil size={17} />
            </button>
            <button
              type="button"
              className="icon-button detail-delete"
              onClick={removePost}
              disabled={deleting}
              aria-label="删除帖子"
            >
              <Trash2 size={17} />
            </button>
          </View>
        ) : (
          <View className="detail-topbar__spacer" />
        )}
      </View>

      <View className="detail-layout">
        {loading ? (
          <PageState kind="loading" message="正在打开这篇帖子" />
        ) : error || !post ? (
          <PageState kind="error" title={denied ? "帖子访问被拒绝" : unavailable ? "帖子不可访问" : "帖子暂时没有加载出来"}
            message={error} retry={unavailable ? undefined : loadPost}
            action={{ label: "返回浏览", run: backOrHome }} />
        ) : (
          <View className="detail-article">
            <View className="detail-author">
              <Avatar name={post.author.displayName} src={post.author.avatarUrl} fileId={post.author.avatarFileId} active={visible} size="large" />
              <View className="detail-author__copy">
                {socialAvailable && user ? (
                  <button type="button" className="text-button detail-author__name" onClick={() => openPublicProfile(post.author.id)}>
                    {post.author.displayName}
                  </button>
                ) : <Text className="detail-author__name">{post.author.displayName}</Text>}
                <Text className="detail-author__meta">@{post.author.username}
                  <Text className="detail-date">{fullDate(post.createdAt)}</Text>
                </Text>
              </View>
              {customizationAvailable ? <button type="button" className="secondary-button detail-author__card" onClick={() =>
                void Taro.navigateTo({ url: `/pages/customization/index?communityId=${post.community.id}&userId=${post.author.id}` })}>社区资料卡片</button> : null}
            </View>

            <View className="detail-context">
              <Text className="detail-context__community">{post.community.name}</Text>
              <Text className="detail-context__divider">/</Text>
              <Text>{post.section.name}{post.section.status === "ARCHIVED" ? "（已归档）" : ""}</Text>
            </View>
            {post.title ? <Text className="detail-title">{post.title}</Text> : null}
            {owner && restriction ? <p className="detail-restriction">{restriction}</p> : null}
            {own && post.moderation ? <p className="detail-restriction">{post.moderation.reason}</p> : null}
            {post.tags?.length ? <div className="detail-tags"><PostTags tags={post.tags} /></div> : null}
            {deleteError ? <p className="form-error" role="alert">{deleteError}</p> : null}
            {post.body ? <Text className="detail-content">{post.body}</Text> : null}
            {post.attachments?.length ? (
              <section className="post-attachments" aria-label="帖子附件">
                {post.attachments.map(({ fileId, altText, file }) =>
                  <MediaAttachment key={fileId} file={file} altText={altText} active={visible} />,
                )}
              </section>
            ) : null}
            {postExtensionsAvailable && visible && post.status === "PUBLISHED" && !restoringSession ? (
              <PostInteractions key={`${post.id}:${token}`} post={post} showComments={showComments} />
            ) : null}
          </View>
        )}
      </View>
    </PageFrame>
  );
}
