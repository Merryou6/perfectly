import type { CommentWriteResult, InteractionPermission } from "./index";

export type PollResultsVisibility = "ALWAYS" | "AFTER_PARTICIPATION" | "AFTER_CLOSE";

interface ParticipationRules {
  topic: string;
  closesAt: string | null;
  allowChange: boolean;
}

export interface PollConfigInput extends ParticipationRules {
  options: string[];
  mode: "SINGLE" | "MULTIPLE";
  resultsVisibility: PollResultsVisibility;
}

export interface ScoreConfigInput extends ParticipationRules {
  targets: string[];
  minScore: number;
  maxScore: number;
  instructions: string;
}

export interface SpecialPostItem {
  id: number;
  label: string;
}

export interface PollConfig extends Omit<PollConfigInput, "options"> {
  options: SpecialPostItem[];
}

export interface ScoreConfig extends Omit<ScoreConfigInput, "targets"> {
  targets: SpecialPostItem[];
}

export type SpecialPostInput =
  | { postType: "POLL"; typeConfig: PollConfigInput }
  | { postType: "SCORE"; typeConfig: ScoreConfigInput };

export type SpecialPostConfig =
  | { postType: "POLL"; typeConfig: PollConfig }
  | { postType: "SCORE"; typeConfig: ScoreConfig };

export type SpecialPostType = SpecialPostConfig["postType"];

interface ParticipationState {
  serverTime: string;
  closed: boolean;
  participation: InteractionPermission;
  comment: InteractionPermission;
}

export interface PollState extends ParticipationState {
  config: PollConfig;
  myOptionIds: number[];
  summary: { voters: number; options: Array<{ optionId: number; votes: number }> } | null;
}

export interface ScoreValue { targetId: number; score: number }

export interface ScoreState extends ParticipationState {
  config: ScoreConfig;
  myScores: ScoreValue[];
  summary: {
    participants: number;
    targets: Array<{ targetId: number; count: number; average: number | null; distribution: Array<{ score: number; count: number }> }>;
  };
}

export interface SubmitPollInput {
  optionIds: number[];
  alsoComment: boolean;
}

export interface SubmitScoreInput {
  scores: ScoreValue[];
  alsoComment: boolean;
}

export interface SpecialParticipationResult<T extends PollState | ScoreState> {
  state: T;
  comment: CommentWriteResult | null;
}
