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
  instructions: string;
}

export interface QaConfigInput extends ParticipationRules {
  answerMode: "SINGLE";
}

export interface PredictionConfigInput extends ParticipationRules {
  opensAt?: string | null;
  options: string[];
  resultsVisibility: PollResultsVisibility;
}

export interface LotteryConfigInput extends ParticipationRules {
  prize: string;
  winnerCount: number;
  eligibility?: string;
  memberOnly?: boolean;
  minParticipants?: number;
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
  minScore: number;
  maxScore: number;
}

export interface QaConfig extends QaConfigInput {}
export interface PredictionConfig extends Omit<PredictionConfigInput, "options"> {
  options: SpecialPostItem[];
}
export interface LotteryConfig extends LotteryConfigInput {}

export type SpecialPostInput =
  | { postType: "POLL"; typeConfig: PollConfigInput }
  | { postType: "SCORE"; typeConfig: ScoreConfigInput }
  | { postType: "QA"; typeConfig: QaConfigInput }
  | { postType: "PREDICTION"; typeConfig: PredictionConfigInput }
  | { postType: "LOTTERY"; typeConfig: LotteryConfigInput };

export type SpecialPostConfig =
  | { postType: "POLL"; typeConfig: PollConfig }
  | { postType: "SCORE"; typeConfig: ScoreConfig }
  | { postType: "QA"; typeConfig: QaConfig }
  | { postType: "PREDICTION"; typeConfig: PredictionConfig }
  | { postType: "LOTTERY"; typeConfig: LotteryConfig };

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

export interface ScorePreview {
  participants: number;
  targets: Array<{ id: number; label: string; count: number; average: number | null }>;
}

export interface ScoreState extends ParticipationState {
  config: ScoreConfig;
  myScores: ScoreValue[];
  commentedScores?: ScoreValue[];
  summary: {
    participants: number;
    targets: Array<{ targetId: number; count: number; average: number | null; distribution: Array<{ score: number; count: number }> }>;
  };
}

export interface QaAnswer {
  id: number;
  body: string;
  author: { id: number; displayName: string };
  status: "PUBLISHED" | "HIDDEN" | "DELETED";
  accepted: boolean;
  createdAt: string;
}

export interface QaState extends ParticipationState {
  config: QaConfig;
  answers: QaAnswer[];
  acceptedAnswerId: number | null;
  accept: InteractionPermission;
}

export type LotteryOutcome = "PENDING" | "DRAWN" | "CANCELLED" | "INSUFFICIENT";

export interface PredictionState extends ParticipationState {
  config: PredictionConfig;
  myOptionId: number | null;
  resultOptionId: number | null;
  resultPublishedAt: string | null;
  summary: Array<{ optionId: number; predictions: number }> | null;
  publishResult: InteractionPermission;
}

export interface LotteryState extends ParticipationState {
  config: LotteryConfig;
  participantCount: number;
  participated: boolean;
  outcome: LotteryOutcome;
  winners: number[];
  myResult: "WINNER" | "NOT_WINNER" | null;
  resultAt: string | null;
  draw: InteractionPermission;
}

export interface SubmitPollInput {
  optionIds: number[];
  alsoComment: boolean;
}

export interface SubmitScoreInput {
  scores: ScoreValue[];
  alsoComment: boolean;
}

export interface SubmitPredictionInput { optionId: number }
export interface SubmitLotteryInput { }
export interface SubmitQaAnswerInput { body: string }
export interface AcceptQaAnswerInput { answerId: number }
export interface PublishPredictionResultInput { optionId: number }

export interface SpecialParticipationResult<T extends PollState | ScoreState | PredictionState | LotteryState | QaState> {
  state: T;
  comment: CommentWriteResult | null;
}
