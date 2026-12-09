import type { InteractionPermission, PageResult, PostAttachment, PostAttachmentInput, UserSummary } from "./index";

export type ChannelType = "TEXT" | "VOICE" | "MIXED";
export type ChannelStatus = "OPEN" | "CLOSED";

export interface Channel {
  id: number;
  communityId: number;
  name: string;
  description: string;
  type: ChannelType;
  status: ChannelStatus;
  memberOnly: boolean;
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

export interface CreateChannelInput { name: string; description: string; memberOnly: boolean; type?: ChannelType }
export interface UpdateChannelInput extends CreateChannelInput { status: ChannelStatus }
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

export type VoiceSignal =
  | { type: "join" | "presence"; participant: VoiceParticipant }
  | { type: "leave"; peerId: string }
  | { type: "description"; from: string; to: string; description: { type: "offer" | "answer"; sdp?: string } }
  | { type: "ice"; from: string; to: string; candidate: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null } }
  | { type: "removed"; to: string };
