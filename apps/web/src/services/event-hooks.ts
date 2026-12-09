import type {
  EventHook, HookAssistDraft, HookAssistInput, HookEventDefinition, HookInput, HookIssue, HookLog, HookRunStatus,
  HookSample, PageResult,
} from "@perfectly/contracts";
import { request } from "./request";

const root = (id: number) => `/communities/${id}/hooks`;
export const eventHooksApi = {
  events: (id: number, signal: AbortSignal) =>
    request<HookEventDefinition[]>({ path: `${root(id)}/events`, auth: true, signal }),
  list: (id: number, signal: AbortSignal) =>
    request<EventHook[]>({ path: root(id), auth: true, signal }),
  save(id: number, input: HookInput, hook?: EventHook) {
    return request<EventHook>({
      path: hook ? `${root(id)}/${hook.id}` : root(id), auth: true, method: hook ? "PATCH" : "POST",
      data: { ...input, ...(hook ? { version: hook.version } : {}) },
    });
  },
  setEnabled: (id: number, hook: EventHook, enabled: boolean) =>
    request<EventHook>({ path: `${root(id)}/${hook.id}/enabled`, auth: true, method: "PUT", data: { version: hook.version, enabled } }),
  remove: (id: number, hook: EventHook) =>
    request<null>({ path: `${root(id)}/${hook.id}?version=${hook.version}`, auth: true, method: "DELETE" }),
  validate: (id: number, input: HookInput) =>
    request<HookIssue[]>({ path: `${root(id)}/validate`, auth: true, method: "POST", data: { eventType: input.eventType, script: input.script } }),
  test: (id: number, input: HookInput, sample: HookSample, hookId?: number) =>
    request<HookLog>({ path: `${root(id)}/test`, auth: true, method: "POST", data: { input, sample, hookId } }),
  logs(id: number, page: number, status: HookRunStatus | "", hookId: number | undefined, signal: AbortSignal) {
    const query = new URLSearchParams({ page: String(page), pageSize: "10" });
    if (status) query.set("status", status);
    if (hookId) query.set("hookId", String(hookId));
    return request<PageResult<HookLog>>({ path: `${root(id)}/logs?${query}`, auth: true, signal });
  },
  assist: (id: number, input: HookAssistInput, signal: AbortSignal) =>
    request<HookAssistDraft>({ path: `${root(id)}/assist`, auth: true, method: "POST", data: input, signal }),
};
