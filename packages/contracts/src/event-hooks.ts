import type { CardInteraction, CardSource } from "./community-cards";

export interface CommunityAnnouncement {
  id: number;
  text: string;
  createdAt: string;
}

export interface PublishCommunityAnnouncementInput {
  text: string;
  clientRequestId: string;
}

export type HookEventType = "USER_ONLINE"
  | "AFTER_MEMBER_JOIN"
  | "AFTER_MEMBER_LEAVE"
  | "BEFORE_POST_PUBLISH"
  | "AFTER_POST_PUBLISH"
  | "BEFORE_POST_VIEW"
  | "AFTER_POST_VIEW"
  | "BEFORE_COMMENT"
  | "AFTER_COMMENT"
  | "AFTER_VOTE"
  | "AFTER_RATE"
  | "AFTER_LOTTERY_JOIN"
  | "AFTER_ANSWER_ACCEPTED"
  | "AFTER_PREDICTION_JOIN"
  | "BEFORE_MESSAGE_SEND"
  | "AFTER_MESSAGE_SEND"
  | "AFTER_FILE_UPLOAD"
  | "BEFORE_FILE_DOWNLOAD";

export interface HookEventDefinition {
  event: HookEventType;
  label: string;
  timing: string;
  blocking: boolean;
  parameters: Record<string, string>;
  methods: string[];
  example: string;
}
export interface HookInput { name: string; event: HookEventType; script: string }
export interface EventHook extends HookInput {
  id: number;
  communityId: number;
  version: number;
  enabled: boolean;
}
export type HookUpdate = (HookInput | { enabled: boolean }) & { version: number };
export type HookRunStatus = "SUCCESS" | "DENIED" | "TIMEOUT" | "ERROR";
export interface HookLog {
  id: number;
  createdAt: string;
  hookId: number;
  hookName: string;
  info: {
    version: number;
    event: HookEventType;
    eventId: string;
    userId: number;
    durationMs: number;
    status: HookRunStatus;
    logs: string[];
    error?: string;
    line?: number;
    column?: number;
  };
}
export interface GeneratedScript { script: string | null; summary: string; unsupported: string[] }
export interface PresenceTicket { ticket: string; expiresAt: string }
export interface CommunitySignal { id: string; communityId: number; type: "community.broadcast" | "hook.alert"; text: string }

export type HookAssistInput = { kind: "hook"; eventType: HookEventType; prompt: string }
  | { kind: "card-action"; source: CardSource; prompt: string };

export type HookAssistDraft = {
  purpose: string;
  parameters: string[];
  permission: string;
  impact: string;
} & ({ kind: "hook"; script: string } | { kind: "card-action"; action: CardInteraction });
