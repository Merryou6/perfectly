import Taro from "@tarojs/taro";
import type { AuthSession } from "@perfectly/contracts";

const mockSessionKey = "perfectly_mock_session";
const tokenKey = "perfectly_token";
const userKey = "perfectly_user";
const browserSessionKey = "perfectly_browser_session";
const rememberedAccountKey = __MOCK_MODE__ ? "perfectly_mock_remembered_account" : "perfectly_remembered_account";
let onInvalidated: (token: string) => void;

function readSession() {
  if (__MOCK_MODE__) {
    const stored = window.sessionStorage.getItem(mockSessionKey);
    const session = stored ? JSON.parse(stored) as { token: string; sessionId?: string } : undefined;
    return { key: session?.sessionId ?? session?.token ?? "", browser: Boolean(session?.sessionId) };
  }
  const sessionId = window.localStorage.getItem(browserSessionKey);
  return { key: sessionId || Taro.getStorageSync<string>(tokenKey) || "", browser: Boolean(sessionId) };
}

let active = readSession();

export function getSessionKey() {
  return active.key;
}

export function getBrowserSessionId() {
  return active.browser ? active.key : "";
}

export function writeSession({ token, user, sessionId }: AuthSession) {
  if (__MOCK_MODE__) {
    window.sessionStorage.setItem(mockSessionKey, JSON.stringify({ token, user, sessionId }));
  } else if (sessionId) {
    window.localStorage.setItem(browserSessionKey, sessionId);
    clearLegacySession();
  } else {
    Taro.setStorageSync(tokenKey, token);
    Taro.setStorageSync(userKey, user);
  }
  active = { key: sessionId ?? token, browser: Boolean(sessionId) };
}

function clearLegacySession() {
  if (__MOCK_MODE__) {
    window.sessionStorage.removeItem(mockSessionKey);
  } else {
    Taro.removeStorageSync(tokenKey);
    Taro.removeStorageSync(userKey);
  }
}

export function clearStoredSession() {
  const stored = readSession();
  if (active.key === stored.key && active.browser === stored.browser) {
    clearLegacySession();
    if (!__MOCK_MODE__) window.localStorage.removeItem(browserSessionKey);
  }
  active = { key: "", browser: false };
}

export function readRememberedAccount() {
  return window.localStorage.getItem(rememberedAccountKey) ?? "";
}

export function saveRememberedAccount(username: string) {
  if (username) window.localStorage.setItem(rememberedAccountKey, username);
  else window.localStorage.removeItem(rememberedAccountKey);
}

export function onSharedSessionChanged(callback: (token: string) => void) {
  if (__MOCK_MODE__) return;
  window.addEventListener("storage", (event) => {
    if (event.storageArea !== window.localStorage ||
        (event.key !== tokenKey && event.key !== browserSessionKey && event.key !== null)) return;
    const next = readSession();
    if (next.key === active.key && next.browser === active.browser) return;
    active = next;
    callback(next.key);
  });
}

export function onSessionInvalidated(callback: (token: string) => void) {
  onInvalidated = callback;
}

export function invalidateSession(token: string) {
  if (token !== active.key) return;
  if (onInvalidated) onInvalidated(token);
  else clearStoredSession();
}
