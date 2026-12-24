import type { EventHook, HookAssistDraft, HookAssistInput, HookEventDefinition, HookInput, HookEventType, HookLog, PageResult, GeneratedScript } from "@perfectly/contracts";
import { request } from "./request";
const root = (id: number) => `/communities/${id}/hooks`;
export const eventHooksApi = {
  events: (signal: AbortSignal) => request<HookEventDefinition[]>({ path: "/hooks/events", auth: true, signal }),
  list: (id: number, signal: AbortSignal) => request<EventHook[]>({ path: root(id), auth: true, signal }),
  save: (id: number, data: HookInput, hook?: EventHook) => request<EventHook>({
    path: hook ? "/hooks/" + hook.id : root(id), auth: true, method: hook ? "PATCH" : "POST",
    data: { ...data, ...(hook ? { version: hook.version } : {}) },
  }),
  toggle: (hook: EventHook) => request<EventHook>({ path: "/hooks/" + hook.id, auth: true, method: "PATCH",
    data: { version: hook.version, enabled: !hook.enabled } }),
  remove: (hook: EventHook) => request<null>({ path: "/hooks/" + hook.id + "?version=" + hook.version, method: "DELETE", auth: true }),
  runs: (id: number, page: number, signal: AbortSignal) => request<PageResult<HookLog>>({
    path: "/hooks/" + id + "/runs?page=" + page + "&pageSize=10", auth: true, signal,
  }),
  generate: (id: number, event: HookEventType, prompt: string) => request<GeneratedScript>({
    path: root(id) + "/generate", auth: true, method: "POST", data: { event, prompt },
  }),
  assist: (id: number, input: HookAssistInput, signal: AbortSignal) =>
    request<HookAssistDraft>({ path: `${root(id)}/assist`, auth: true, method: "POST", data: input, signal }),
};
