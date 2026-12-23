import { fromLivePostType } from "./live-special-type";
import type {
  ContentAttachment, ListPostsQuery, LotteryConfig, PollConfig, Post, PostTag, PredictionConfig, QaConfig, ScoreConfig, Tag,
  CommunityDetail, SectionSummary,
} from "@perfectly/contracts";

export type LivePost = Omit<Post, "attachments" | "tags"> & {
  commentCount?: number;
  rating?: { average: number | null; count: number };
  attachments?: ContentAttachment[];
  tags?: Tag[];
  special?: {
    startsAt?: string | null;
    endsAt: string | null;
    config: { type: string; topic?: string; options?: PollConfig["options"]; maxChoices?: number;
      allowChange?: boolean; resultsVisibility?: PollConfig["resultsVisibility"]; resultsAfterClose?: boolean;
      min?: number; max?: number; description?: string; prize?: string; winnerCount?: number; memberOnly?: boolean;
      eligibility?: string; minParticipants?: number };
  } | null;
};

export function fromLiveTag(tag: Tag): PostTag {
  return { id: tag.id, name: tag.name, status: tag.active ? "ACTIVE" : "DISABLED" };
}

export function fromLivePost({ attachments, tags, commentCount, rating, ...post }: LivePost): Post {
  const config = post.special?.config;
  const poll: PollConfig | undefined = config?.type === "POLL" && config.options ? {
    topic: config.topic ?? "",
    options: config.options,
    mode: (config.maxChoices ?? 1) > 1 ? "MULTIPLE" : "SINGLE",
    allowChange: config.allowChange !== false,
    closesAt: post.special?.endsAt ?? null,
    resultsVisibility: config.resultsVisibility ?? (config.resultsAfterClose ? "AFTER_CLOSE" : "ALWAYS"),
  } : undefined;
  const score: ScoreConfig | undefined = config?.type === "RATING" && config.options ? {
    topic: config.topic ?? "", targets: config.options, allowChange: config.allowChange !== false,
    closesAt: post.special?.endsAt ?? null, minScore: 2, maxScore: 10, instructions: config.description ?? "",
  } : undefined;
  const closesAt = post.special?.endsAt ?? null;
  const prediction: PredictionConfig | undefined = config?.type === "PREDICTION" && config.options ? {
    topic: config.topic ?? "", options: config.options, allowChange: config.allowChange !== false, closesAt,
    opensAt: post.special?.startsAt ?? null, resultsVisibility: config.resultsVisibility ?? "ALWAYS",
  } : undefined;
  const lottery: LotteryConfig | undefined = config?.type === "LOTTERY" && config.prize ? {
    topic: config.topic ?? "", prize: config.prize, winnerCount: config.winnerCount ?? 1, allowChange: false, closesAt,
    memberOnly: config.memberOnly === true, eligibility: config.eligibility, minParticipants: config.minParticipants,
  } : undefined;
  const qa: QaConfig | undefined = config?.type === "QNA" ? {
    topic: config.topic ?? "", allowChange: config.allowChange !== false, closesAt, answerMode: "SINGLE",
  } : undefined;
  const typeConfig = poll ?? score ?? prediction ?? lottery ?? qa;
  return {
    ...post,
    postType: fromLivePostType(post.postType),
    ...(typeConfig ? { typeConfig } : {}),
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
