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

let confirmationId = 0;

interface Confirmation {
  title: string;
  content: string;
  confirmText?: string;
  cancelText?: string;
  confirmColor?: string;
}

export function confirmAction({ title, content, confirmText = "确定", cancelText = "取消", confirmColor }: Confirmation) {
  const trigger = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "action-confirm";
  dialog.setAttribute("aria-label", title);
  const heading = document.createElement("h2");
  heading.textContent = title;
  const description = document.createElement("p");
  description.id = "confirm-" + ++confirmationId;
  description.textContent = content;
  dialog.setAttribute("aria-describedby", description.id);

  const actions = document.createElement("form");
  actions.method = "dialog";
  const cancel = document.createElement("button");
  cancel.type = "submit";
  cancel.autofocus = true;
  cancel.value = "cancel";
  cancel.className = "secondary-button taro-model__cancel";
  cancel.textContent = cancelText;
  const confirm = document.createElement("button");
  confirm.type = "submit";
  confirm.value = "confirm";
  confirm.className = "primary-button taro-model__confirm";
  const label = document.createElement("span");
  label.textContent = confirmText;
  confirm.append(label);
  if (confirmColor || /删除|退出|停用|禁用|移出|解除|放弃|撤销|归档/.test(title)) {
    confirm.classList.add("action-confirm__danger");
  }
  actions.append(cancel, confirm);
  dialog.append(heading, description, actions);
  document.body.append(dialog);
  return new Promise<boolean>((resolve) => {
    const dismiss = () => dialog.close("cancel");
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (state.token !== previous.token) dismiss();
    });
    window.addEventListener("hashchange", dismiss);
    dialog.onclick = (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
    };
    dialog.onclose = () => {
      unsubscribe();
      window.removeEventListener("hashchange", dismiss);
      dialog.remove();
      resolve(dialog.returnValue === "confirm");
      // Some callers disable the submitting button until their promise settles.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body && trigger instanceof HTMLElement && trigger.isConnected) {
          trigger.focus({ preventScroll: true });
        }
      });
    };
    dialog.showModal();
  });
}
