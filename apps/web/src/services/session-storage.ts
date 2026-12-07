import Taro from "@tarojs/taro";
import type { User } from "@perfectly/contracts";

type Session = { token: string; user: User | null };
const mockSessionKey = "perfectly_mock_session";
let onInvalidated: (token: string) => void;

export function readSession(): Session {
  if (__MOCK_MODE__) {
    const session = window.sessionStorage.getItem(mockSessionKey);
    return session ? JSON.parse(session) as Session : { token: "", user: null };
  }
  return {
    token: Taro.getStorageSync<string>("perfectly_token") || "",
    user: Taro.getStorageSync<User>("perfectly_user") || null,
  };
}

export function writeSession(token: string, user: User) {
  if (__MOCK_MODE__) {
    window.sessionStorage.setItem(mockSessionKey, JSON.stringify({ token, user }));
    return;
  }
  Taro.setStorageSync("perfectly_token", token);
  Taro.setStorageSync("perfectly_user", user);
}

export function clearStoredSession() {
  if (__MOCK_MODE__) {
    window.sessionStorage.removeItem(mockSessionKey);
    return;
  }
  Taro.removeStorageSync("perfectly_token");
  Taro.removeStorageSync("perfectly_user");
}

export function onSessionInvalidated(callback: (token: string) => void) {
  onInvalidated = callback;
}

export function invalidateSession(token: string) {
  if (token !== readSession().token) return;
  if (onInvalidated) onInvalidated(token);
  else clearStoredSession();
}
