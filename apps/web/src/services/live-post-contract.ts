import { fromLivePostType } from "./live-special-type";
import type { ContentAttachment, ListPostsQuery, Post, PostTag, Tag, CommunityDetail, SectionSummary } from "@perfectly/contracts";

export type LivePost = Omit<Post, "attachments" | "tags"> & {
  commentCount?: number;
  rating?: { average: number | null; count: number };
  attachments?: ContentAttachment[];
  tags?: Tag[];
};

export function fromLiveTag(tag: Tag): PostTag {
  return { id: tag.id, name: tag.name, status: tag.active ? "ACTIVE" : "DISABLED" };
}

export function fromLivePost({ attachments, tags, commentCount, rating, ...post }: LivePost): Post {
  return {
    ...post,
    postType: fromLivePostType(post.postType),
    liveAttachments: attachments,
    tags: tags?.map(fromLiveTag),
    interactionSummary: commentCount === undefined ? post.interactionSummary : { commentCount, rating },
  };
}

export function toLiveSearch({ tagIds, dateFrom, dateTo, ...query }: ListPostsQuery) {
  return { ...query, tags: tagIds?.length ? tagIds.join(",") : undefined, from: dateFrom, to: dateTo };
}

export function mediaUrl(base: string, attachment: ContentAttachment): string | null {
  const route = attachment.url;
  if (attachment.available === false || !route?.startsWith("/api/v1/files/")) return null;
  return base.replace(/\/$/, "") + route.slice("/api/v1".length);
}

type LiveRule = NonNullable<SectionSummary["postingRules"]> & { requiredFields?: string[] };
export type LiveCommunityDetail = Omit<CommunityDetail, "sections"> & {
  sections: Array<Omit<SectionSummary, "postingRules"> & { postingRules?: LiveRule | null }>;
};
export function fromLiveCommunity(detail: LiveCommunityDetail): CommunityDetail {
  return { ...detail, sections: detail.sections.map(({ postingRules, ...section }) => ({
    ...section, postingRules: postingRules && {
      ...postingRules,
      guidelines: postingRules.guidelines ?? [],
      allowedTypes: postingRules.allowedTypes?.map((type) => fromLivePostType(type) as typeof type),
      requiresTitle: postingRules.requiresTitle ?? postingRules.requiredFields?.includes("title"),
      requiresBody: postingRules.requiresBody ?? postingRules.requiredFields?.includes("body"),
    },
  })) };
}
