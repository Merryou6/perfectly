import type { DriveDownload, DriveFileList, DriveFileQuery, FileSummary } from "@perfectly/contracts";
import { queryString } from "./api";
import { request } from "./request";

export const driveAvailable = __MOCK_MODE__;

function driveRequest<T>(options: Parameters<typeof request<T>>[0]) {
  if (!driveAvailable) return Promise.reject(new Error("云盘服务尚未接入"));
  return request<T>(options);
}

export const driveApi = {
  list: (communityId: number, query: DriveFileQuery & { reference?: 1 } = {}, signal?: AbortSignal) =>
    driveRequest<DriveFileList>({ path: `/communities/${communityId}/files${queryString(query)}`, auth: true, signal }),
  remove: (communityId: number, fileId: number) =>
    driveRequest<null>({ path: `/communities/${communityId}/files/${fileId}`, method: "DELETE", auth: true }),
};

export async function downloadDriveFile(file: FileSummary, signal: AbortSignal) {
  const { url, expiresAt } = await driveRequest<DriveDownload>({
    path: `/files/${file.id}/download${queryString({ communityId: file.driveCommunityId })}`, auth: true, signal,
  });
  if (!url.startsWith(`/files/${file.id}/download-content?`) || Date.parse(expiresAt) <= Date.now()) {
    throw new Error("下载地址已失效，请重新下载");
  }
  const data = await driveRequest<Blob>({ path: url, auth: true, signal });
  signal.throwIfAborted();
  const localUrl = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.download = file.name;
  link.href = localUrl;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(localUrl), 1000);
}
