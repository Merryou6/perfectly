import { request } from "./request";

export async function communityFileUrl(fileId: string, signal?: AbortSignal, manage = false) {
  const path = `/files/${encodeURIComponent(fileId)}/access${manage ? "?manage=1" : ""}`;
  if (__MOCK_MODE__) {
    const blob = await request<Blob>({ path, auth: true, signal });
    signal?.throwIfAborted();
    return URL.createObjectURL(blob);
  }
  const { url } = await request<{ url: string }>({ path, auth: true, signal });
  if (!url.startsWith("/api/v1/files/")) throw new Error("无法获取文件地址");
  return __API_BASE__.replace(/\/$/, "") + url.slice("/api/v1".length);
}
