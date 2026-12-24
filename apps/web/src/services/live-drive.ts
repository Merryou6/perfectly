import type { PageResult, UploadedFile, UserSummary } from "@perfectly/contracts";
import { request } from "./request";

export interface SharedFile extends UploadedFile { uploader?: UserSummary }
export const liveDrive = {
  list: (communityId: number, page: number, signal?: AbortSignal) => request<PageResult<SharedFile>>({
    path: `/files?communityId=${communityId}&page=${page}`, auth: true, signal,
  }),
  manage: (communityId: number, page: number, signal?: AbortSignal) => request<PageResult<SharedFile>>({
    path: `/files/manage?communityId=${communityId}&page=${page}`, auth: true, signal,
  }),
  remove: (id: string) => request<null>({ path: `/files/${encodeURIComponent(id)}`, method: "DELETE", auth: true }),
};
