import type { FileSummary, UploadPolicy, UploadPurpose, UploadResult } from "@perfectly/contracts";
import { request } from "./request";

export const uploadsAvailable = __MOCK_MODE__;

function fileRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!uploadsAvailable) return Promise.reject(new Error("文件服务尚未接入"));
  return request<T>(options);
}

export const mediaApi = {
  policy: (purpose: UploadPurpose, signal: AbortSignal) =>
    fileRequest<UploadPolicy>({ path: `/files/upload-policy?purpose=${purpose}`, signal }),
  reusableDoodles: (signal: AbortSignal) =>
    fileRequest<FileSummary[]>({ path: "/files/reusable-doodles", auth: true, signal }),
  upload: (file: File, purpose: UploadPurpose, signal: AbortSignal, onProgress: (value: number) => void, communityId?: number,
    doodle?: FileSummary["doodle"]) => {
    const data = new FormData();
    data.set("purpose", purpose);
    data.set("file", file);
    if (doodle) {
      data.set("doodleReusable", String(doodle.reusable));
      if (doodle.originalId !== undefined) data.set("originalId", String(doodle.originalId));
    }
    if (communityId !== undefined) data.set("communityId", String(communityId));
    return fileRequest<UploadResult>({ path: "/files", method: "POST", data, auth: true, signal, onProgress });
  },
  get: (id: number, signal: AbortSignal) =>
    fileRequest<FileSummary>({ path: `/files/${id}`, auth: true, signal }),
  content: (id: number, variant: "original" | "poster", signal: AbortSignal) =>
    fileRequest<Blob>({ path: `/files/${id}/content?variant=${variant}`, auth: true, signal }),
};
