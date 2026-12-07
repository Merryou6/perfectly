import { useRef, useState } from "react";
import Taro, { useDidHide, useDidShow, useRouter } from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { postsApi } from "@/services/api";
import { backOrHome, confirmAction } from "@/services/navigation";
import { ApiError } from "@/services/transport";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { useAuthStore } from "@/store/auth";
import type { Post } from "@/types";
import { fullDate } from "@/utils/date";
import "./index.css";

export default function PostDetailPage() {
  const router = useRouter();
  const id = Number(router.params.id);
  const { user } = useAuthStore();
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [visible, setVisible] = useState(true);
  const requestId = useRef(0);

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
    try {
      const result = await postsApi.get(id);
      if (request !== requestId.current) return;
      if (result.status !== "PUBLISHED") {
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
      setError(err instanceof Error ? err.message : "帖子加载失败");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  };

  useDidShow(() => {
    setVisible(true);
    void loadPost();
  });
  useDidHide(() => {
    setVisible(false);
    requestId.current += 1;
  });

  const removePost = async () => {
    if (!post) return;
    const confirmed = await confirmAction({
      title: "删除帖子",
      content: "删除后无法恢复，确定继续吗？",
      confirmText: "删除",
      confirmColor: "#B94D31",
    });
    if (!confirmed) return;

    setDeleting(true);
    try {
      await postsApi.remove(post.id);
      Taro.showToast({ title: "帖子已删除", icon: "none" });
      backOrHome();
    } catch (err) {
      Taro.showToast({
        title: err instanceof Error ? err.message : "删除失败",
        icon: "none",
      });
    } finally {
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
        {post && !loading && !error && user?.id === post.author.id ? (
          <View className="detail-actions">
            <button
              type="button"
              className="icon-button"
              onClick={() => Taro.navigateTo({ url: `/pages/publish/index?id=${post.id}&returnToDetail=1` })}
              aria-label="编辑帖子"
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
          <PageState kind="error" title={unavailable ? "帖子不可访问" : "帖子暂时没有加载出来"}
            message={error} retry={unavailable ? undefined : loadPost}
            action={{ label: "返回浏览", run: backOrHome }} />
        ) : (
          <View className="detail-article">
            <View className="detail-author">
              <Avatar name={post.author.displayName} src={post.author.avatarUrl} fileId={post.author.avatarFileId} active={visible} size="large" />
              <View className="detail-author__copy">
                <Text className="detail-author__name">{post.author.displayName}</Text>
                <Text className="detail-author__meta">@{post.author.username}</Text>
              </View>
            </View>

            <Text className="detail-date">{fullDate(post.createdAt)}</Text>
            <View className="detail-context">
              <Text className="detail-context__community">{post.community.name}</Text>
              <Text className="detail-context__divider">/</Text>
              <Text>{post.section.name}{post.section.status === "ARCHIVED" ? "（已归档）" : ""}</Text>
            </View>
            {post.title ? <Text className="detail-title">{post.title}</Text> : null}
            {post.body ? <Text className="detail-content">{post.body}</Text> : null}
            {post.attachments?.length ? (
              <section className="post-attachments" aria-label="帖子附件">
                {post.attachments.map(({ fileId, altText, file }) =>
                  <MediaAttachment key={fileId} file={file} altText={altText} active={visible} />,
                )}
              </section>
            ) : null}

            <View className="detail-end">
              <View className="detail-end__line" />
              <Text>END OF POST</Text>
              <View className="detail-end__line" />
            </View>
          </View>
        )}
      </View>
    </PageFrame>
  );
}
