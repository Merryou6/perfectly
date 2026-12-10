import type { PageResult } from "@perfectly/contracts";
import { request } from "./request";

export interface LiveHookEvent {
  event: string;
  fields: string[];
  fieldTypes?: Record<string, string>;
  description?: string;
  actions: string[];
}
export interface LiveHook {
  id: number;
  name: string;
  event: string;
  program: unknown;
  enabled: boolean;
  version: number;
  deletedAt: string | null;
}
interface HookRun { id: number; test: boolean; success: boolean; info: unknown; createdAt: string; }
interface HookPreview { matched: boolean; actions: unknown[]; notes?: string[]; }

export const liveHooks = {
  events: (signal: AbortSignal) => request<LiveHookEvent[]>({ path: "/hooks/events", auth: true, signal }),
  list: (id: number, signal?: AbortSignal) => request<LiveHook[]>({ path: `/communities/${id}/hooks`, auth: true, signal }),
  save: (id: number, data: Pick<LiveHook, "name" | "event" | "program">, hook?: LiveHook) =>
    request<LiveHook>({ path: hook ? `/hooks/${hook.id}` : `/communities/${id}/hooks`, method: hook ? "PATCH" : "POST", auth: true,
      data: { ...data, ...(hook ? { version: hook.version } : {}) } }),
  toggle: (hook: LiveHook) => request<LiveHook>({ path: `/hooks/${hook.id}`, method: "PATCH", auth: true,
    data: { version: hook.version, enabled: !hook.enabled } }),
  remove: (hook: LiveHook) => request<null>({ path: `/hooks/${hook.id}?version=${hook.version}`, method: "DELETE", auth: true }),
  preview: (id: number, event: string, program: unknown, context: unknown) =>
    request<HookPreview>({ path: `/communities/${id}/hooks/preview`, method: "POST", auth: true, data: { event, program, context } }),
  test: (id: number, context: unknown) =>
    request<HookPreview>({ path: `/hooks/${id}/test`, method: "POST", auth: true, data: { context } }),
  runs: (id: number, page: number, signal: AbortSignal) => request<PageResult<HookRun>>({
    path: `/hooks/${id}/runs?page=${page}&pageSize=10`, auth: true, signal,
  }),
  generate: (id: number, event: string, prompt: string) => request<{ summary: string; program: unknown; unsupported: string[] }>({
    path: `/communities/${id}/hooks/generate`, auth: true, method: "POST", data: { event, prompt },
  }),
  announcements: (id: number, page: number, signal: AbortSignal) => request<PageResult<{ id: number; text: string; createdAt: string }>>({
    path: `/communities/${id}/announcements?page=${page}&pageSize=5`, signal,
  }),
};
