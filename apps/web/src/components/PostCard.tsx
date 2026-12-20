import { useEffect, useState } from "react";
import { Text, View } from "@tarojs/components";
import { ChevronRight, MessageSquare, Paperclip, Star } from "lucide-react";
import type { Post } from "@/types";
import { mediaUrl } from "@/services/live-post-contract";
import { isSpecialType, specialPosts } from "@/components/special-posts/registry";
import { fullDate, relativeTime } from "@/utils/date";
import { ImagePreviewDialog } from "./media/LivePostMedia";
import { Avatar } from "./Avatar";
import { PostTags } from "./PostTags";
import "./PostCard.css";

interface PostCardProps {
  post: Post;
  onOpen: (post: Post) => void;
  active?: boolean;
}

export function PostCard({ post, onOpen, active = true }: PostCardProps) {
  const attachments = post.liveAttachments ?? [];
  const preview = active ? attachments.find((file) => file.kind === "IMAGE" && mediaUrl(__API_BASE__, file)) : undefined;
  const previewUrl = preview ? mediaUrl(__API_BASE__, preview) : null;
  const previewAlt = preview?.name || post.title || "帖子图片";
  const [zoom, setZoom] = useState(false);
  const attachmentCount = attachments.length || post.attachments?.length || 0;
  const typeLabel = post.postType !== "NORMAL" && isSpecialType(post.postType)
    ? specialPosts[post.postType].label
    : null;

  useEffect(() => {
    setZoom(false);
  }, [previewUrl]);

  return (
    <>
      <article className="post-card" onClick={() => onOpen(post)}>
        <View className="post-card__header">
          <Avatar name={post.author.displayName} src={post.author.avatarUrl} fileId={post.author.avatarFileId} active={active} size="small" />
          <Text className="post-card__name">{post.author.displayName}</Text>
          <span className="post-card__meta">
            <time className="post-card__time" dateTime={post.createdAt} title={fullDate(post.createdAt)}>
              {relativeTime(post.createdAt)}
            </time>
            <span className="post-card__location">
              {post.community.name} / {post.section.name}
            </span>
          </span>
        </View>

        <span className={`post-card__main${previewUrl ? " post-card__main--with-media" : ""}`}>
          <span className="post-card__text">
            {(typeLabel || post.locked || post.title) ? (
              <span className="post-card__headline">
                {typeLabel ? <span className="post-card__badge">{typeLabel}</span> : null}
                {post.locked ? <span className="post-card__badge">已锁定</span> : null}
                {post.title ? <Text className="post-card__title">{post.title}</Text> : null}
              </span>
            ) : null}
            {post.body ? <Text className="post-card__content">{post.body}</Text> : null}
          </span>
          {previewUrl ? (
            <span className="post-card__media">
              <button
                type="button"
                className="post-card__preview-button"
                aria-label={`查看大图 ${previewAlt}`}
                onClick={(event) => {
                  event.stopPropagation();
                  setZoom(true);
                }}
              >
                <img src={previewUrl} alt={previewAlt} loading="lazy" className="post-card__preview" />
              </button>
            </span>
          ) : null}
        </span>

        <View className="post-card__footer">
          {post.interactionSummary?.commentCount !== undefined ? (
            <span className="post-card__action"><MessageSquare size={13} aria-hidden="true" />{post.interactionSummary.commentCount} 条评论</span>
          ) : null}
          {post.interactionSummary?.rating ? (
            <span className="post-card__action">
              <Star size={13} aria-hidden="true" />
              {post.interactionSummary.rating.average === null
                ? "暂无评分"
                : `${post.interactionSummary.rating.average} 分 · ${post.interactionSummary.rating.count} 人评分`}
            </span>
          ) : null}
          {attachmentCount ? <span className="post-card__action"><Paperclip size={13} aria-hidden="true" />{attachmentCount} 个附件</span> : null}
          {post.tags?.length ? <span className="post-card__tags"><PostTags tags={post.tags} /></span> : null}
          <button
            type="button"
            className="post-card__read"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(post);
            }}
          >
            阅读全文<ChevronRight size={13} aria-hidden="true" />
          </button>
        </View>
      </article>
      {previewUrl && zoom ? (
        <ImagePreviewDialog open={zoom} src={previewUrl} alt={previewAlt} onClose={() => setZoom(false)} />
      ) : null}
    </>
  );
}
