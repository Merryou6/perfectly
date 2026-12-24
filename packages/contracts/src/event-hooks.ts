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

export type HookEventType = "member.online" | "post.beforeView" | "post.viewed" | "post.published" | "comment.published";
export type HookOperation = "log" | "notify" | "allow" | "deny";

export interface HookSample {
  community: { id: number; name: string };
  user: { id: number; displayName: string } | null;
  post?: { id: number; title: string | null };
  comment?: { id: number };
  occurredAt: string;
}

export interface HookEventDefinition {
  type: HookEventType;
  label: string;
  timing: string;
  blocking: boolean;
  fields: string[];
  operations: HookOperation[];
  sample: HookSample;
}

export interface HookInput {
  name: string;
  eventType: HookEventType;
  script: string;
  timeoutMs: number;
}

export interface EventHook extends HookInput {
  id: number;
  communityId: number;
  version: number;
  enabled: boolean;
  updatedAt: string;
}

export interface HookIssue {
  code: "SYNTAX" | "PARAMETER" | "RETURN" | "OPERATION" | "LIMIT";
  line: number;
  message: string;
}

export type HookRunStatus = "SUCCESS" | "INVALID" | "FAILED" | "TIMEOUT";

export interface HookRun {
  status: HookRunStatus;
  durationMs: number;
  decision: "ALLOW" | "DENY" | null;
  message?: string;
  output: string[];
  issues: HookIssue[];
}

export interface HookLog extends HookRun {
  id: number;
  eventId: number;
  hookId: number | null;
  hookName: string;
  version: number | null;
  eventType: HookEventType;
  source: "TEST" | "EVENT";
  occurredAt: string;
}

export type HookAssistInput = { kind: "hook"; eventType: HookEventType; prompt: string }
  | { kind: "card-action"; source: CardSource; prompt: string };

export type HookAssistDraft = {
  purpose: string;
  parameters: string[];
  permission: string;
  impact: string;
} & ({ kind: "hook"; script: string } | { kind: "card-action"; action: CardInteraction });
