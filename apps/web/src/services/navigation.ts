import { useEffect } from "react";
import Taro from "@tarojs/taro";
import type { CommunitySummary, CommunityViewerState, User } from "@perfectly/contracts";
import { useAuthStore } from "../store/auth";

export function useSignedInRoute() {
  const { token, user } = useAuthStore();
  const signedIn = Boolean(token && user);
  useEffect(() => {
    if (!signedIn) void Taro.redirectTo({ url: "/pages/login/index" });
  }, [signedIn]);
  return signedIn;
}

export function canManageCommunity(
  user: User | null, community: CommunitySummary | null, viewer: CommunityViewerState | null,
) {
  if (!community || !user) return false;
  const membership = viewer?.membership;
  return user.role === "ADMIN" || community.ownerId === user.id ||
    (membership?.role === "ADMIN" && membership.status === "APPROVED");
}

export async function confirmAction(options: Parameters<typeof Taro.showModal>[0]) {
  return (await Taro.showModal(options)).confirm;
}
