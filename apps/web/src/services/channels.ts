import type { Channel, ChannelEvents, ChannelHistory, ChannelMessage, ChannelMessageAck, ChannelPage, CreateChannelInput, CreateChannelMessageInput, UpdateChannelInput, VoiceChannelAdmission } from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const channelsAvailable = __MOCK_MODE__;

function channelRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!channelsAvailable) return Promise.reject(new Error("频道服务尚未接入"));
  return request<T>({ ...options, auth: true });
}

export const channelsApi = {
  voice: (channelId: number, signal: AbortSignal) =>
    channelRequest<VoiceChannelAdmission>({ path: `/channels/${channelId}/voice`, signal }),
  removeVoice: (channelId: number, peerId: string, signal: AbortSignal) =>
    channelRequest<{ peerId: string }>({ path: `/channels/${channelId}/voice/remove`, method: "POST", data: { peerId }, signal }),
  list: (communityId: number, page: number, signal?: AbortSignal) =>
    channelRequest<ChannelPage & { canManage: boolean }>({ path: `/communities/${communityId}/channels${queryString({ page })}`, signal }),
  create: (communityId: number, data: CreateChannelInput) =>
    channelRequest<Channel>({ path: `/communities/${communityId}/channels`, method: "POST", data }),
  update: (channelId: number, data: UpdateChannelInput) =>
    channelRequest<Channel>({ path: `/channels/${channelId}`, method: "PATCH", data }),
  history: (channelId: number, before?: number, signal?: AbortSignal) =>
    channelRequest<ChannelHistory>({ path: `/channels/${channelId}/messages${queryString({ before })}`, signal }),
  events: (channelId: number, after: number, signal: AbortSignal) =>
    channelRequest<ChannelEvents>({ path: `/channels/${channelId}/events${queryString({ after: after || undefined })}`, signal }),
  send: (channelId: number, data: CreateChannelMessageInput, signal?: AbortSignal) =>
    channelRequest<ChannelMessageAck>({ path: `/channels/${channelId}/messages`, method: "POST", data, signal }),
  remove: (channelId: number, messageId: number, signal: AbortSignal) =>
    channelRequest<ChannelMessage>({ path: `/channels/${channelId}/messages/${messageId}`, method: "DELETE", signal }),
};

export function subscribeChannel(channelId: number, initialCursor: number, signal: AbortSignal, handlers: {
  onEvents: (result: ChannelEvents) => Promise<number | void>;
  onError: (error: unknown) => boolean;
}) {
  let cursor = initialCursor;
  let timer: ReturnType<typeof setTimeout>;
  const poll = async () => {
    try {
      const result = await channelsApi.events(channelId, cursor, signal);
      if (signal.aborted) return;
      cursor = (await handlers.onEvents(result)) ?? Math.max(cursor, result.cursor);
    } catch (error) {
      if (signal.aborted || !handlers.onError(error)) return;
    }
    if (!signal.aborted) timer = setTimeout(() => void poll(), 1000);
  };
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  void poll();
}
