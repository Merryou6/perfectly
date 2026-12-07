import type { ComponentType } from "react";
import type { SpecialPostInput, SpecialPostType } from "@perfectly/contracts";
import { initialSpecialDraft, pollInput, PollDraftFields, scoreInput, ScoreDraftFields, type DraftProps, type SpecialDraft } from "./DraftFields";
import { PollParticipation, ScoreParticipation, type ParticipationProps } from "./Participation";

interface SpecialRegistration {
  label: string;
  empty: () => SpecialDraft;
  Editor: ComponentType<DraftProps>;
  serialize: (draft: SpecialDraft) => SpecialPostInput;
  Panel: ComponentType<ParticipationProps>;
}

export const specialPosts: Record<SpecialPostType, SpecialRegistration> = {
  POLL: { label: "投票", empty: () => initialSpecialDraft(2), Editor: PollDraftFields, serialize: pollInput, Panel: PollParticipation },
  SCORE: { label: "多对象打分", empty: () => initialSpecialDraft(1), Editor: ScoreDraftFields, serialize: scoreInput, Panel: ScoreParticipation },
};

export const specialTypes = Object.keys(specialPosts) as SpecialPostType[];

export function isSpecialType(value: string): value is SpecialPostType {
  return Object.prototype.hasOwnProperty.call(specialPosts, value);
}
