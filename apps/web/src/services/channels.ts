import type { Channel, ChannelDirectory, ChannelEvents, ChannelGroup, ChannelGroupInput, ChannelHistory, ChannelMessage, ChannelMessageAck, ChannelSummary, CreateChannelInput, CreateChannelMessageInput, LiveChannel, UpdateChannelInput, VoiceChannelAdmission, VoiceRoster } from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const channelsAvailable = true;

const directoryPath = (communityId: number) => `/communities/${communityId}/channel-directory`;
const groupsPath = (communityId: number) => `/communities/${communityId}/channel-groups`;

function channelRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!__MOCK_MODE__) return Promise.reject(new Error("频道服务尚未接入"));
  return request<T>({ ...options, auth: true });
}

export const channelsApi = {
  voice: (channelId: number, signal: AbortSignal) =>
    channelRequest<VoiceChannelAdmission>({ path: `/channels/${channelId}/voice`, signal }),
  removeVoice: (channelId: number, peerId: string, signal: AbortSignal) =>
    channelRequest<{ peerId: string }>({ path: `/channels/${channelId}/voice/remove`, method: "POST", data: { peerId }, signal }),
  directory: (communityId: number, signal: AbortSignal) =>
    channelRequest<ChannelDirectory<Channel>>({ path: directoryPath(communityId), signal }),
  createGroup: (communityId: number, data: ChannelGroupInput) =>
    channelRequest<ChannelGroup>({ path: groupsPath(communityId), method: "POST", data }),
  updateGroup: (communityId: number, groupId: number, data: ChannelGroupInput) =>
    channelRequest<ChannelGroup>({ path: `${groupsPath(communityId)}/${groupId}`, method: "PATCH", data }),
  create: (communityId: number, data: CreateChannelInput) =>
    channelRequest<Channel>({ path: `/communities/${communityId}/channels`, method: "POST", data }),
  update: (_communityId: number, channelId: number, data: UpdateChannelInput) =>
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

function fromLiveChannel({ kind, active, ...channel }: LiveChannel): ChannelSummary {
  return { ...channel, type: kind, status: active ? "OPEN" : "CLOSED" };
}

export const liveChannelsApi = {
  directory: (communityId: number, signal: AbortSignal) =>
    request<ChannelDirectory<LiveChannel>>({ path: directoryPath(communityId), auth: true, signal })
      .then(({ items, ...directory }) => ({ ...directory, items: items.map(fromLiveChannel) })),
  createGroup: (communityId: number, data: ChannelGroupInput) =>
    request<ChannelGroup>({ path: groupsPath(communityId), method: "POST", auth: true, data }),
  updateGroup: (communityId: number, groupId: number, data: ChannelGroupInput) =>
    request<ChannelGroup>({ path: `${groupsPath(communityId)}/${groupId}`, method: "PATCH", auth: true, data }),
  create: (communityId: number, { type, ...data }: CreateChannelInput) =>
    request<LiveChannel>({ path: `/communities/${communityId}/channels`, method: "POST", auth: true, data: { ...data, kind: type } }).then(fromLiveChannel),
  update: (communityId: number, channelId: number, { status, ...data }: UpdateChannelInput) =>
    request<LiveChannel>({ path: `/communities/${communityId}/channels/${channelId}`, method: "PATCH", auth: true, data: { ...data, active: status === "OPEN" } }).then(fromLiveChannel),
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

export function subscribeVoiceRoster(communityId: number, channelIds: number[], signal: AbortSignal, onRoster: (roster: VoiceRoster) => void) {
  if (__MOCK_MODE__) {
    void import("../mocks/voice-signaling").then(({ watchVoiceRoster }) => watchVoiceRoster(channelIds, signal, onRoster));
    return;
  }
  let timer: ReturnType<typeof setTimeout>;
  const poll = async () => {
    try {
      const roster = await request<VoiceRoster>({ path: `/communities/${communityId}/channel-voice-roster`, auth: true, signal });
      if (!signal.aborted) onRoster(roster);
    } catch {
      if (!signal.aborted) onRoster({});
    }
    if (!signal.aborted) timer = setTimeout(() => void poll(), 2000);
  };
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  void poll();
}
