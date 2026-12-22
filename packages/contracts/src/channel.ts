import type { InteractionPermission, PageResult, PostAttachment, PostAttachmentInput, UserSummary } from "./index";

export type ChannelType = "TEXT" | "VOICE";
export type ChannelStatus = "OPEN" | "CLOSED";

export interface ChannelGroup { id: number; communityId: number; name: string }
export interface ChannelGroupInput { name: string }

export interface ChannelDirectory<T> {
  community: { id: number; name: string };
  groups: ChannelGroup[];
  items: T[];
  canManage: boolean;
}

export interface LiveChannel {
  id: number;
  communityId: number;
  groupId: number;
  name: string;
  description: string;
  kind: ChannelType;
  memberOnly: boolean;
  active: boolean;
}

export interface ChannelSummary {
  id: number;
  communityId: number;
  groupId: number;
  name: string;
  description: string;
  type: ChannelType;
  status: ChannelStatus;
  memberOnly: boolean;
}

export interface Channel extends ChannelSummary {
  createdAt: string;
  actions: { edit: boolean; close: boolean; send: boolean; enter: boolean };
}

export interface ChannelMessage {
  id: number;
  channelId: number;
  clientRequestId?: string;
  author: UserSummary | null;
  body: string | null;
  attachments: PostAttachment[];
  createdAt: string;
  status: "PUBLISHED" | "DELETED";
  actions: { remove: boolean };
}

export interface ChannelHistory {
  items: ChannelMessage[];
  olderBefore: number | null;
  cursor: number;
}

export interface ChannelSettings { name: string; description: string; memberOnly: boolean }
export interface CreateChannelInput extends ChannelSettings { groupId: number; type: ChannelType }
export interface UpdateChannelInput extends ChannelSettings { status: ChannelStatus }
export interface CreateChannelMessageInput { clientRequestId: string; body: string | null; attachments: PostAttachmentInput[] }
export interface ChannelMessageAck { clientRequestId: string; message: ChannelMessage }
export interface ChannelEvent { sequence: number; message: ChannelMessage }
export interface ChannelEvents {
  channel: Channel;
  send: InteractionPermission;
  events: ChannelEvent[];
  cursor: number;
  requiresHistory: boolean;
  onlineCount: number;
}
export type ChannelPage = PageResult<Channel>;

export interface VoiceChannelAdmission {
  channelId: number;
  user: UserSummary;
  canRemove: boolean;
}

export interface VoiceParticipant {
  peerId: string;
  user: UserSummary;
  muted: boolean;
}

export interface VoiceRosterMember {
  user: UserSummary;
  muted: boolean;
}

export type VoiceRoster = Record<number, VoiceRosterMember[]>;

export interface VoiceSpeaker {
  peerId: string;
  userId: number;
}

export type VoiceSpeakingEvent = VoiceSpeaker & { type: "peer.speaking"; enabled: boolean };

export type VoiceSignal =
  | { type: "join" | "presence"; participant: VoiceParticipant }
  | { type: "leave"; peerId: string }
  | { type: "speaking"; peerId: string; enabled: boolean }
  | { type: "description"; from: string; to: string; description: { type: "offer" | "answer"; sdp?: string } }
  | { type: "ice"; from: string; to: string; candidate: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { type: "removed"; to: string };
