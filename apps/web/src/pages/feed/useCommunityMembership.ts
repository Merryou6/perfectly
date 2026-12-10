import { useEffect, useRef, useState } from "react";
import type { CommunityDetail, CommunityViewerState, User } from "@perfectly/contracts";
import { communitiesApi } from "@/services/api";
import { confirmAction, openLogin } from "@/services/navigation";
import { useAuthStore } from "@/store/auth";

export function useCommunityMembership(
  community: CommunityDetail | null,
  user: User | null,
  token: string,
  refresh: number,
  onChange: (communityId: number, token: string) => void,
) {
  const communityId = community?.id;
  const key = communityId && user && token ? `${communityId}:${token}` : "";
  const currentKey = useRef(key);
  currentKey.current = key;
  const [record, setRecord] = useState<{ key: string; state: CommunityViewerState } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [actionFailure, setActionFailure] = useState<{ key: string; message: string } | null>(null);
  const [pending, setPending] = useState<Record<string, "join" | "leave">>({});
  const requestId = useRef(0);
  const writes = useRef(new Set<string>());
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const load = async () => {
    if (!communityId || !key || writes.current.has(key)) return;
    const id = ++requestId.current;
    setFailure(null);
    try {
      const state = await communitiesApi.viewer(communityId);
      if (id === requestId.current && currentKey.current === key) setRecord({ key, state });
    } catch (err) {
      if (id === requestId.current && currentKey.current === key) {
        setRecord(null);
        setFailure({ key, message: err instanceof Error ? err.message : "成员状态加载失败" });
      }
    }
  };

  useEffect(() => {
    void load();
    return () => { requestId.current += 1; };
  }, [key, refresh]);

  const change = async (action: "join" | "leave") => {
    if (!communityId) return;
    if (!key) {
      openLogin();
      return;
    }
    if (writes.current.has(key)) return;
    writes.current.add(key);
    ++requestId.current;
    setPending((current) => ({ ...current, [key]: action }));
    setFailure(null);
    setActionFailure(null);
    try {
      if (action === "leave" && !await confirmAction({
        title: "退出社区",
        content: "退出后将失去成员专属权限，仍可浏览公开帖子。",
        confirmText: "退出",
      })) return;
      if (!active.current || currentKey.current !== key || useAuthStore.getState().token !== token) return;
      const state = await communitiesApi[action](communityId);
      if (active.current) {
        if (currentKey.current === key) setRecord({ key, state });
        onChange(communityId, token);
      }
    } catch (err) {
      if (active.current && currentKey.current === key) {
        setActionFailure({ key, message: err instanceof Error ? err.message : "成员状态更新失败" });
      }
    } finally {
      writes.current.delete(key);
      if (active.current) {
        setPending(({ [key]: _, ...remaining }) => remaining);
        if (currentKey.current === key && useAuthStore.getState().token === token) void load();
      }
    }
  };

  return {
    viewer: record?.key === key ? record.state : null,
    error: failure?.key === key ? failure.message : "",
    actionError: actionFailure?.key === key ? actionFailure.message : "",
    pending: pending[key] ?? null,
    load,
    change,
  };
}
