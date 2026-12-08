import type { Channel, ChannelHistoryQuery, ChannelMessage, ChannelMessageAck, ChannelMessagePage, CreateChannelInput, CreateChannelMessageInput, UpdateChannelInput } from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const channelsAvailable = __MOCK_MODE__;
function channelRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!channelsAvailable) return Promise.reject(new Error("频道服务尚未接入"));
  return request<T>(options);
}
export const channelsApi = {
  list: (communityId: number, signal?: AbortSignal) => channelRequest<{ items: Channel[]; total: number; page: number; pageSize: number }>({ path: `/communities/${communityId}/channels?page=1&pageSize=100`, auth: true, signal }),
  create: (communityId: number, data: CreateChannelInput) => channelRequest<Channel>({ path: `/communities/${communityId}/channels`, method: "POST", data, auth: true }),
  update: (channelId: number, data: UpdateChannelInput) => channelRequest<Channel>({ path: `/channels/${channelId}`, method: "PATCH", data, auth: true }),
  history: (channelId: number, query: ChannelHistoryQuery = {}, signal?: AbortSignal) => channelRequest<ChannelMessagePage>({ path: `/channels/${channelId}/messages${queryString(query)}`, auth: true, signal }),
  send: (channelId: number, data: CreateChannelMessageInput, signal?: AbortSignal) => channelRequest<ChannelMessageAck>({ path: `/channels/${channelId}/messages`, method: "POST", data, auth: true, signal }),
  remove: (channelId: number, messageId: number) => channelRequest<ChannelMessage>({ path: `/channels/${channelId}/messages/${messageId}`, method: "DELETE", auth: true }),
};

export interface ChannelClientState { connection: "DISCONNECTED" | "CONNECTING" | "CONNECTED"; messages: ChannelMessage[]; pending: Record<string, CreateChannelMessageInput>; error: string }
export function createChannelClient(channelId: number) {
  let active = true;
  const pending: Record<string, CreateChannelMessageInput> = {};
  const abort = new AbortController();
  return {
    abort: () => { active = false; abort.abort(); },
    signal: abort.signal,
    isActive: () => active,
    pending,
    requestId: () => `channel-${channelId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  };
}
