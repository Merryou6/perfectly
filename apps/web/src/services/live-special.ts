import type { SpecialPostInput } from "@perfectly/contracts";
import { request } from "./request";

export { toLivePostType, fromLivePostType } from "./live-special-type";
export function liveSpecialPayload(input: SpecialPostInput) {
  const c = input.typeConfig;
  const common = { ...(c.closesAt ? { endsAt: c.closesAt } : {}), allowChange: c.allowChange };
  switch (input.postType) {
    case "POLL": return { ...common, topic: input.typeConfig.topic, options: input.typeConfig.options,
      maxChoices: input.typeConfig.mode === "SINGLE" ? 1 : input.typeConfig.options.length,
      resultsVisibility: input.typeConfig.resultsVisibility };
    case "SCORE": return { ...common, topic: input.typeConfig.topic, options: input.typeConfig.targets,
      min: input.typeConfig.minScore, max: input.typeConfig.maxScore, description: input.typeConfig.instructions };
    case "PREDICTION": return { ...common, topic: input.typeConfig.topic, options: input.typeConfig.options,
      startsAt: input.typeConfig.opensAt ?? new Date().toISOString(), resultsVisibility: input.typeConfig.resultsVisibility };
    case "LOTTERY": return { ...common, topic: input.typeConfig.topic, prize: input.typeConfig.prize, winnerCount: input.typeConfig.winnerCount,
      eligibility: input.typeConfig.eligibility, minParticipants: input.typeConfig.minParticipants, memberOnly: input.typeConfig.memberOnly };
    case "QA": return { ...common, topic: input.typeConfig.topic };
  }
}

type SpecialType = "POLL" | "RATING" | "QNA" | "PREDICTION" | "LOTTERY";
type Option = { id: number; label: string; count?: number; average?: number | null };
export interface LiveSpecialState {
  config: { type: SpecialType; topic?: string; options?: Option[]; maxChoices?: number; min?: number; max?: number;
    prize?: string; description?: string; eligibility?: string; winnerCount?: number; minParticipants?: number; allowChange?: boolean; memberOnly?: boolean };
  status: "SCHEDULED" | "OPEN" | "CLOSED" | "CANCELLED";
  startsAt: string | null;
  serverTime: string;
  resultsVisibility: "ALWAYS" | "AFTER_CLOSE" | "AFTER_PARTICIPATION";
  commentsEnabled: boolean;
  membershipRequired: boolean;
  winnerProfiles: Array<{ id: number; displayName: string }>;
  endsAt: string | null;
  result: { commentId?: number; optionId?: number; winners?: number[]; insufficient?: boolean } | null;
  statistics: { participants: number; options?: Option[] } | null;
  myEntry: number[] | Record<string, number | boolean> | null;
  canParticipate?: boolean;
  canResolve?: boolean;
  canCancel?: boolean;
}

export const liveSpecialApi = {
  get: (id: number, signedIn: boolean, signal: AbortSignal) => request<LiveSpecialState>({
    path: `/posts/${id}/special${signedIn ? "/me" : ""}`, auth: signedIn, signal,
  }),
  participate: (id: number, data: { value?: unknown; comment?: string; includeComment?: boolean }, signal: AbortSignal) =>
    request<{ activity: LiveSpecialState; comment: unknown }>({ path: `/posts/${id}/special/participate`, method: "POST", data, auth: true, signal }),
  resolve: (id: number, data: { commentId?: number; optionId?: number }, signal: AbortSignal, cancel = false) =>
    request<LiveSpecialState>({ path: `/posts/${id}/special/${cancel ? "cancel" : "resolve"}`, method: "POST", data, auth: true, signal }),
};
