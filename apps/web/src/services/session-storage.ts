import Taro from "@tarojs/taro";
import type { User } from "@perfectly/contracts";

const mockSessionKey = "perfectly_mock_session";
const tokenKey = "perfectly_token";
const userKey = "perfectly_user";
let onInvalidated: (token: string) => void;

function readStoredToken(): string {
  if (__MOCK_MODE__) {
    const session = window.sessionStorage.getItem(mockSessionKey);
    return session ? (JSON.parse(session) as { token: string }).token : "";
  }
  return Taro.getStorageSync<string>(tokenKey) || "";
}

let activeToken = readStoredToken();

export function getSessionToken() {
  return activeToken;
}

export function writeSession(token: string, user: User) {
  if (__MOCK_MODE__) {
    window.sessionStorage.setItem(mockSessionKey, JSON.stringify({ token, user }));
  } else if (token !== activeToken || token === readStoredToken()) {
    Taro.setStorageSync(tokenKey, token);
    Taro.setStorageSync(userKey, user);
  }
  activeToken = token;
}

export function clearStoredSession() {
  if (__MOCK_MODE__) {
    window.sessionStorage.removeItem(mockSessionKey);
  } else if (activeToken === readStoredToken()) {
    Taro.removeStorageSync(tokenKey);
    Taro.removeStorageSync(userKey);
  }
  activeToken = "";
}

export function onSharedSessionChanged(callback: (token: string) => void) {
  if (__MOCK_MODE__) return;
  window.addEventListener("storage", (event) => {
    if (event.storageArea !== window.localStorage || (event.key !== tokenKey && event.key !== null)) return;
    const token = readStoredToken();
    if (token === activeToken) return;
    activeToken = token;
    callback(token);
  });
}

export function onSessionInvalidated(callback: (token: string) => void) {
  onInvalidated = callback;
}

export function invalidateSession(token: string) {
  if (token !== activeToken) return;
  if (onInvalidated) onInvalidated(token);
  else clearStoredSession();
}
