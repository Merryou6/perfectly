import { useEffect } from "react";
import Taro, { useDidShow } from "@tarojs/taro";
import type { CommunitySummary, CommunityViewerState, User } from "@perfectly/contracts";
import { useAuthStore } from "../store/auth";

export const HOME_PATH = "/pages/feed/index";
const LOGIN_PATH = "/pages/login/index";
export const PROFILE_PATH = "/pages/profile/index";
export const MEMBER_PROFILE_PATH = "/pages/member-profile/index";
export const EDIT_PROFILE_PATH = "/pages/profile-edit/index";
export const MY_POSTS_PATH = "/pages/my-posts/index";
export const MY_COMMENTS_PATH = "/pages/my-comments/index";
export const SEARCH_PATH = "/pages/search/index";
export const SOCIAL_PATH = "/pages/social/index";
export const PLATFORM_MANAGEMENT_PATH = "/pages/platform-admin/index";
const returnParams: Record<string, readonly string[]> = {
  "/pages/community-admin/index": ["communityId", "tab", "type"],
  [PLATFORM_MANAGEMENT_PATH]: [],
  [PROFILE_PATH]: [],
  [EDIT_PROFILE_PATH]: [],
  [MY_POSTS_PATH]: [],
  [MY_COMMENTS_PATH]: [],
  [SOCIAL_PATH]: ["tab", "userId"],
  "/pages/post-detail/index": ["id", "mine", "comments"],
  "/pages/publish/index": ["id", "communityId", "sectionId", "returnToDetail"],
  "/pages/card-editor/index": ["communityId"],
  "/pages/channels/index": ["communityId"],
  "/pages/community-files/index": ["communityId", "fileId"],
};

export function openPublicProfile(userId: number) {
  void Taro.navigateTo({ url: `${SOCIAL_PATH}?userId=${userId}` });
}

export function memberProfilePath(userId: number) {
  return MEMBER_PROFILE_PATH + "?userId=" + userId;
}

export function openMemberProfile(userId: number) {
  void Taro.navigateTo({ url: memberProfilePath(userId) });
}

export function openLogin() {
  void Taro.navigateTo({ url: LOGIN_PATH });
}

export function openRouteLogin(path: keyof typeof returnParams, params: Taro.RouterInfo["params"]) {
  const destination = protectedDestination(path, params);
  void Taro.navigateTo({ url: destination ? LOGIN_PATH + "?returnTo=" + encodeURIComponent(destination) : LOGIN_PATH });
}

export function backOrHome() {
  if (Taro.getCurrentPages().length < 2) {
    void Taro.reLaunch({ url: HOME_PATH });
    return;
  }
  void Taro.navigateBack({ fail: () => Taro.reLaunch({ url: HOME_PATH }) });
}

function protectedDestination(path: string, params: Taro.RouterInfo["params"]): string | undefined {
  if (!Object.prototype.hasOwnProperty.call(returnParams, path)) return;
  const query = new URLSearchParams();
  for (const key of returnParams[path]) {
    const value = params[key];
    if (typeof value === "string") query.set(key, value);
  }
  return query.size ? `${path}?${query}` : path;
}

export function finishLogin(returnTo?: string) {
  if (typeof returnTo === "string") {
    try {
      const [path, query] = decodeURIComponent(returnTo).split("?", 2);
      const destination = protectedDestination(path, Object.fromEntries(new URLSearchParams(query)));
      if (destination) {
        void Taro.redirectTo({
          url: destination,
          fail: () => Taro.reLaunch({ url: HOME_PATH }),
        });
        return;
      }
    } catch {
      // Malformed parameters fall back to the in-app page stack.
    }
  }
  backOrHome();
}

export function useSignedInRoute(path: keyof typeof returnParams, params: Taro.RouterInfo["params"] = {}, leaving = false) {
  const { token, user } = useAuthStore();
  const returnTo = protectedDestination(path, params);
  const requireLogin = () => {
    const pages = Taro.getCurrentPages();
    if (returnTo && !useAuthStore.getState().token && !leaving && pages[pages.length - 1]?.route === path) {
      void Taro.redirectTo({ url: `${LOGIN_PATH}?returnTo=${encodeURIComponent(returnTo)}` });
    }
  };
  useDidShow(requireLogin);
  useEffect(requireLogin, [token, returnTo, leaving]);
  return Boolean(token && user);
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
