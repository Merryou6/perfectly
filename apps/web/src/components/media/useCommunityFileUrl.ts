import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth";
import { communityFileUrl } from "@/services/community-files";

export function useCommunityFileUrl(fileId?: string, manage = false, attempt = 0) {
  const token = useAuthStore((state) => state.token);
  const [resource, setResource] = useState<{ id: string; token: string; url: string; manage: boolean; attempt: number }>();
  useEffect(() => {
    if (!fileId || !token) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    void communityFileUrl(fileId, controller.signal, manage).then((url) => {
      if (url.startsWith("blob:")) {
        if (controller.signal.aborted) return URL.revokeObjectURL(url);
        objectUrl = url;
      }
      if (!controller.signal.aborted) setResource({ id: fileId, token, url, manage, attempt });
    }, () => {});
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [fileId, token, manage, attempt]);
  return resource?.id === fileId && resource?.token === token && resource.manage === manage && resource.attempt === attempt ? resource.url : null;
}
