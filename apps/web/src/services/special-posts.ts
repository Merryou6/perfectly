import type {
  PollState, ScoreState, SpecialParticipationResult, SubmitPollInput, SubmitScoreInput,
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
