import type {
  AcceptQaAnswerInput, LotteryState, PollState, PredictionState, PublishPredictionResultInput, QaState, ScoreState,
  SpecialParticipationResult, SubmitLotteryInput, SubmitPollInput, SubmitPredictionInput, SubmitQaAnswerInput, SubmitScoreInput,
} from "@perfectly/contracts";
import { request } from "./request";

function specialRequest<T>(options: Parameters<typeof request<T>>[0]) {
  return __MOCK_MODE__ ? request<T>({ ...options, auth: true }) : Promise.reject(new Error("特殊帖子尚未接入"));
}

export const pollApi = {
  get: (id: number, signal: AbortSignal) => specialRequest<PollState>({ path: `/posts/${id}/poll`, signal }),
  submit: (id: number, data: SubmitPollInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<PollState>>({ path: `/posts/${id}/poll`, method: "POST", data, signal }),
};

export const scoreApi = {
  get: (id: number, signal: AbortSignal) => specialRequest<ScoreState>({ path: `/posts/${id}/score`, signal }),
  submit: (id: number, data: SubmitScoreInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<ScoreState>>({ path: `/posts/${id}/score`, method: "POST", data, signal }),
};

export const qaApi = {
  get: (id: number, signal: AbortSignal) => specialRequest<QaState>({ path: `/posts/${id}/qa`, signal }),
  answer: (id: number, data: SubmitQaAnswerInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<QaState>>({ path: `/posts/${id}/qa/answers`, method: "POST", data, signal }),
  accept: (id: number, data: AcceptQaAnswerInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<QaState>>({ path: `/posts/${id}/qa/accept`, method: "POST", data, signal }),
};

export const predictionApi = {
  get: (id: number, signal: AbortSignal) => specialRequest<PredictionState>({ path: `/posts/${id}/prediction`, signal }),
  submit: (id: number, data: SubmitPredictionInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<PredictionState>>({ path: `/posts/${id}/prediction`, method: "POST", data, signal }),
  publishResult: (id: number, data: PublishPredictionResultInput, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<PredictionState>>({ path: `/posts/${id}/prediction/result`, method: "POST", data, signal }),
};

export const lotteryApi = {
  get: (id: number, signal: AbortSignal) => specialRequest<LotteryState>({ path: `/posts/${id}/lottery`, signal }),
  enter: (id: number, data: SubmitLotteryInput = {}, signal: AbortSignal) =>
    specialRequest<SpecialParticipationResult<LotteryState>>({ path: `/posts/${id}/lottery`, method: "POST", data, signal }),
  draw: (id: number, signal: AbortSignal) =>
    specialRequest<LotteryState>({ path: `/posts/${id}/lottery/draw`, method: "POST", data: {}, signal }),
};
