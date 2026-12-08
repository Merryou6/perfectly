import type { FileSummary, InteractionPermission, PageResult, PostAttachmentInput, UserSummary } from "./index";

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
  attachments: Array<PostAttachmentInput & { file: FileSummary }>;
  createdAt: string;
  status: "PUBLISHED" | "PENDING" | "DELETED";
  actions: { remove: boolean };
}

export interface ChannelHistoryQuery { page?: number; pageSize?: number; before?: string }
export interface CreateChannelInput { name: string; description?: string; type: ChannelType; memberOnly: boolean }
export interface UpdateChannelInput extends CreateChannelInput { status?: ChannelStatus }
export interface CreateChannelMessageInput { clientRequestId: string; body: string | null; attachments: PostAttachmentInput[] }
export interface ChannelMessageAck { clientRequestId: string; message: ChannelMessage }
export interface ChannelAccessState { channel: Channel; connection: "DISCONNECTED" | "CONNECTING" | "CONNECTED"; send: InteractionPermission }
export type ChannelPage = PageResult<Channel>;
export type ChannelMessagePage = PageResult<ChannelMessage>;
