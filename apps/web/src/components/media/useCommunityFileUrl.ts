import { useEffect, useState } from "react";
import { useAuthStore } from "@/store/auth";
import { communityFileUrl } from "@/services/community-files";

export function useCommunityFileUrl(fileId?: string, manage = false) {
  const token = useAuthStore((state) => state.token);
  const [resource, setResource] = useState<{ id: string; token: string; url: string; manage: boolean }>();
  useEffect(() => {
    if (!fileId || !token) return;
    const controller = new AbortController();
    void communityFileUrl(fileId, controller.signal, manage).then((url) => {
      if (!controller.signal.aborted) setResource({ id: fileId, token, url, manage });
    }, () => {});
    return () => controller.abort();
  }, [fileId, token, manage]);
  return resource?.id === fileId && resource?.token === token && resource.manage === manage ? resource.url : null;
}
