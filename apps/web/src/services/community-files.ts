import { request } from "./request";

export async function communityFileUrl(fileId: string, signal?: AbortSignal, manage = false) {
  const { url } = await request<{ url: string }>({ path: `/files/${encodeURIComponent(fileId)}/access${manage ? "?manage=1" : ""}`, auth: true, signal });
  if (!url.startsWith("/api/v1/files/")) throw new Error("无法获取文件地址");
  return __API_BASE__.replace(/\/$/, "") + url.slice("/api/v1".length);
}
