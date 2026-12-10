import { useEffect, useState } from "react";
import { mediaApi, uploadsAvailable } from "@/services/media";
import { moderationApi } from "@/services/moderation";
import type { ModerationTargetType } from "@perfectly/contracts";
import { useAuthStore } from "@/store/auth";

interface AvatarRequest {
  controller: AbortController;
  promise: Promise<string>;
  refs: number;
  url?: string;
}

const avatarRequests = new Map<string, AvatarRequest>();

function acquireAvatar(key: string, id: number): AvatarRequest {
  const current = avatarRequests.get(key);
  if (current) {
    current.refs += 1;
    return current;
  }
  const controller = new AbortController();
  const request: AvatarRequest = {
    controller,
    refs: 1,
    promise: mediaApi.content(id, "original", controller.signal).then((blob) => {
      controller.signal.throwIfAborted();
      request.url = URL.createObjectURL(blob);
      return request.url;
    }),
  };
  avatarRequests.set(key, request);
  return request;
}

export function useMediaResource(
  id: number | undefined, variant: "original" | "poster", enabled: boolean, attempt = 0, sharedAvatar = false,
  moderation?: { type: ModerationTargetType; id: number },
) {
  const userId = useAuthStore((state) => state.user?.id);
  const key = enabled && uploadsAvailable && id ? `${id}:${variant}:${attempt}` : "";
  const scope = moderation ? `${moderation.type}:${moderation.id}` : "";
  const cacheKey = sharedAvatar || scope ? `${userId ?? "guest"}:${scope}:${key}` : key;
  const [result, setResult] = useState<{ key: string; url?: string; error?: string } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!key || !id) return;
    const controller = new AbortController();
    const avatar = sharedAvatar ? acquireAvatar(cacheKey, id) : null;
    let url: string | undefined;
    const resource = avatar?.promise ?? (moderation ? moderationApi.content(moderation, id, variant, controller.signal)
      : mediaApi.content(id, variant, controller.signal)).then((blob) => {
      controller.signal.throwIfAborted();
      url = URL.createObjectURL(blob);
      return url;
    });
    void resource.then((source) => {
      if (!controller.signal.aborted) setResult({ key: cacheKey, url: source });
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setResult({ key: cacheKey, error: err instanceof Error ? err.message : "媒体读取失败" });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      if (avatar && --avatar.refs === 0) {
        avatarRequests.delete(cacheKey);
        avatar.controller.abort();
        if (avatar.url) URL.revokeObjectURL(avatar.url);
      }
    };
  }, [key, cacheKey, id, variant, sharedAvatar]);
  return result?.key === cacheKey ? result : null;
}
