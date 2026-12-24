import type { DriveDeletionPreview, DriveEntries, DriveEntriesQuery, DriveFolder,
  DriveFolderPolicy, DriveMoveResult, DriveStoredFile, FileSummary, UploadedFile } from "@perfectly/contracts";
import { queryString } from "./api";
import { communityFileUrl } from "./community-files";
import { readDriveFile, saveFileDownload } from "./drive";
import { getRequestToken, request } from "./request";
import { getSessionKey } from "./session-storage";

const drivePath = (id: number) => `/communities/${id}/drive`;
const filePath = (id: string) => `/files/${encodeURIComponent(id)}`;

export const driveWorkspace = {
  list: (id: number, query: DriveEntriesQuery = {}, signal?: AbortSignal) => request<DriveEntries>({
    path: drivePath(id) + queryString({ ...query }), auth: true, signal,
  }),
  folders: (id: number, parentId: string | undefined, signal?: AbortSignal) => request<DriveFolder[]>({
    path: `${drivePath(id)}/folders${queryString({ parentId })}`, auth: true, signal,
  }),
  createFolder: (id: number, parentId: string, name: string) => request<DriveFolder>({
    path: `${drivePath(id)}/folders`, method: "POST", data: { parentId, name }, auth: true,
  }),
  getPolicy: (id: number, folderId: string) => request<DriveFolderPolicy>({
    path: `${drivePath(id)}/folders/${folderId}/policy`, auth: true,
  }),
  savePolicy: (id: number, folderId: string, data: DriveFolderPolicy) => request<DriveFolderPolicy>({
    path: `${drivePath(id)}/folders/${folderId}/policy`, method: "PUT", data, auth: true,
  }),
  change: (id: number, entryId: string, data: { name?: string; parentId?: string; onConflict?: "AUTO_RENAME" | "SKIP" }) => request<DriveMoveResult>({
    path: `${drivePath(id)}/entries/${entryId}`, method: "PATCH", data, auth: true,
  }),
  deletePreview: (id: number, folderId: string) => request<DriveDeletionPreview>({
    path: `${drivePath(id)}/folders/${folderId}/deletion-preview`, auth: true,
  }),
  deleteFolder: (id: number, folderId: string, revision: string) => request<null>({
    path: `${drivePath(id)}/folders/${folderId}`, method: "DELETE", data: { revision }, auth: true,
  }),
  deleteFile: (id: number, fileId: string) => request<null>({
    path: __MOCK_MODE__ ? `/communities/${id}/files/${fileId}` : filePath(fileId), method: "DELETE", auth: true,
  }),
};

export function fileSummary(file: DriveStoredFile, communityId: number): FileSummary {
  return { id: Number(file.id), name: file.name, kind: file.kind, size: file.size, mimeType: file.mimeType,
    source: "DRIVE", driveCommunityId: communityId, availability: file.status === "DELETED" ? "DELETED" : "AVAILABLE",
    reviewStatus: file.reviewStatus };
}

export async function verifyDriveReference(file: DriveStoredFile, signal?: AbortSignal) {
  const path = filePath(file.id);
  const saved = __MOCK_MODE__ ? await request<FileSummary>({ path, auth: true, signal })
    : await request<UploadedFile>({ path, auth: true, signal });
  const ready = "availability" in saved ? saved.availability === "AVAILABLE" && (!saved.video || saved.video.status === "READY") : saved.status === "READY";
  if (!ready || ![undefined, "PUBLISHED", "PENDING"].includes(saved.reviewStatus)) throw new Error(`${file.name}已不可引用`);
}

export async function drivePreviewUrl(file: DriveStoredFile, signal: AbortSignal) {
  if (!__MOCK_MODE__) return { url: await communityFileUrl(file.id, signal), release: () => {} };
  const bytes = await request<Blob>({ path: `${filePath(file.id)}/content?variant=original&preview=1`, auth: true, signal });
  signal.throwIfAborted();
  const url = URL.createObjectURL(bytes);
  return { url, release: () => URL.revokeObjectURL(url) };
}

export async function downloadWorkspaceFile(file: Pick<DriveStoredFile, "id" | "name" | "kind" | "size" | "mimeType">, communityId: number, signal: AbortSignal) {
  const session = getSessionKey();
  let bytes: Blob;
  if (__MOCK_MODE__) bytes = await readDriveFile({ ...file, id: Number(file.id), driveCommunityId: communityId, availability: "AVAILABLE" }, signal);
  else {
    const token = await getRequestToken();
    if (!token || getSessionKey() !== session) throw new Error("登录状态已变化，请重新打开云盘");
    const result = await fetch(__API_BASE__ + filePath(file.id) + "/download", { headers: { Authorization: `Bearer ${token}` }, signal });
    if (!result.ok) {
      const error = await result.json().catch(() => null) as { message?: string } | null;
      throw new Error(error?.message ?? "下载失败");
    }
    bytes = await result.blob();
  }
  signal.throwIfAborted();
  if (getSessionKey() !== session) throw new Error("登录状态已变化，请重新打开云盘");
  saveFileDownload(bytes, file.name);
}

export async function uploadWorkspaceFile(communityId: number, folderId: string, file: File,
  uploadId: string, signal: AbortSignal, onProgress: (progress: number) => void) {
  const data = new FormData();
  data.set("communityId", String(communityId));
  data.set("folderId", folderId);
  data.set("purpose", __MOCK_MODE__ ? "DRIVE" : "CLOUD");
  if (!__MOCK_MODE__) data.set("uploadId", uploadId);
  data.set("file", file);
  if (__MOCK_MODE__) {
    const result = await request<{ file: FileSummary }>({ path: "/files", auth: true, method: "POST", data, signal, onProgress });
    return { id: String(result.file.id), status: result.file.video && result.file.video.status !== "READY" ? "PROCESSING" : "READY",
      reviewStatus: result.file.reviewStatus, error: null } as const;
  }
  return request<UploadedFile>({ path: "/files", auth: true, method: "POST", data, signal, onProgress });
}

export async function workspaceUploadState(id: string, signal: AbortSignal) {
  if (__MOCK_MODE__) {
    const file = await request<FileSummary>({ path: filePath(id), auth: true, signal });
    return { status: file.video?.status === "FAILED" ? "FAILED" : file.video && file.video.status !== "READY" ? "PROCESSING" : "READY",
      reviewStatus: file.reviewStatus, error: file.video?.error } as const;
  }
  return request<UploadedFile>({ path: filePath(id), auth: true, signal });
}
