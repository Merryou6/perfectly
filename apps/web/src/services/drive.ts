import type { DriveDownload, DriveFile, DriveFilePage, DriveFileQuery, UploadResult } from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";
import { mediaApi, uploadsAvailable } from "./media";

export const driveAvailable = __MOCK_MODE__;
function driveRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!driveAvailable) return Promise.reject(new Error("云盘服务尚未接入"));
  return request<T>(options);
}
export const driveApi = {
  list: (communityId: number, query: DriveFileQuery = {}, signal?: AbortSignal) => driveRequest<DriveFilePage>({ path: `/communities/${communityId}/files${queryString(query)}`, signal }),
  upload: (communityId: number, file: File, signal: AbortSignal, onProgress: (value: number) => void) => mediaApi.upload(file, "DRIVE", signal, onProgress, communityId) as Promise<UploadResult>,
  download: (fileId: number, signal?: AbortSignal) => driveRequest<DriveDownload>({ path: `/files/${fileId}/download`, signal }),
  content: (fileId: number, signal?: AbortSignal) => driveRequest<Blob>({ path: `/files/${fileId}/content?variant=original`, signal }),
  remove: (communityId: number, fileId: number) => driveRequest<null>({ path: `/communities/${communityId}/files/${fileId}`, method: "DELETE", auth: true }),
  metadata: (fileId: number, signal?: AbortSignal) => driveRequest<DriveFile>({ path: `/files/${fileId}`, auth: true, signal }),
};
