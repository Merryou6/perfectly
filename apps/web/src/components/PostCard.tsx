import { useEffect, useState } from "react";
import { Text, View } from "@tarojs/components";
import { MapPin, MessageSquare, Paperclip, Star } from "lucide-react";
import type { Post } from "@/types";
import { mediaUrl } from "@/services/live-post-contract";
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

  useEffect(() => {
    setZoom(false);
  }, [previewUrl]);

  return (
    <>
      <article className="post-card" onClick={() => onOpen(post)}>
        <View className="post-card__header">
          <Avatar name={post.author.displayName} src={post.author.avatarUrl} fileId={post.author.avatarFileId} active={active} />
          <View className="post-card__author">
            <Text className="post-card__name">{post.author.displayName}</Text>
            <time className="post-card__time" dateTime={post.createdAt} title={fullDate(post.createdAt)}>
              {relativeTime(post.createdAt)}
            </time>
          </View>
        </View>

        {post.title ? <Text className="post-card__title">{post.title}</Text> : null}
        {post.body ? <Text className="post-card__content">{post.body}</Text> : null}
        {previewUrl ? (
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
        ) : null}
        {post.tags?.length ? <span className="post-card__tags"><PostTags tags={post.tags} /></span> : null}

        <View className="post-card__footer">
          <View className="post-card__action">
            <MapPin size={16} />
            <Text>
              {post.community.name} / {post.section.name}
            </Text>
          </View>
          {post.interactionSummary?.commentCount !== undefined ? (
            <span className="post-card__action"><MessageSquare size={15} aria-hidden="true" />{post.interactionSummary.commentCount} 条评论</span>
          ) : null}
          {post.interactionSummary?.rating ? (
            <span className="post-card__action">
              <Star size={15} aria-hidden="true" />
              {post.interactionSummary.rating.average === null
                ? "暂无评分"
                : `${post.interactionSummary.rating.average} 分 · ${post.interactionSummary.rating.count} 人评分`}
            </span>
          ) : null}
          {attachmentCount ? <span className="post-card__action"><Paperclip size={15} aria-hidden="true" />{attachmentCount} 个附件</span> : null}
          <button
            type="button"
            className="post-card__read"
            onClick={(event) => {
              event.stopPropagation();
              onOpen(post);
            }}
          >
            阅读全文
          </button>
        </View>
      </article>
      {previewUrl && zoom ? (
        <ImagePreviewDialog open={zoom} src={previewUrl} alt={previewAlt} onClose={() => setZoom(false)} />
      ) : null}
    </>
  );
}
