import { Text, View } from "@tarojs/components";
import { MapPin, MessageSquare, Star } from "lucide-react";
import type { Post } from "@/types";
import { fullDate, relativeTime } from "@/utils/date";
import { Avatar } from "./Avatar";
import { PostTags } from "./PostTags";
import "./PostCard.css";

interface PostCardProps {
  post: Post;
  onOpen: (post: Post) => void;
  active?: boolean;
}

export function PostCard({ post, onOpen, active = true }: PostCardProps) {
  return (
    <button type="button" className="post-card" onClick={() => onOpen(post)}>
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
        {post.attachments?.length ? <Text>{post.attachments.length} 个附件</Text> : null}
        <Text className="post-card__read">阅读全文</Text>
      </View>
    </button>
  );
}
