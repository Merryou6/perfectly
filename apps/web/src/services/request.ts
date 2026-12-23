import Taro from "@tarojs/taro";
import { getBrowserSessionId, getSessionKey, invalidateSession } from "./session-storage";
import { ApiError, createRequest, type Transport } from "./transport";
import type { ApiEnvelope, AuthSession, BrowserSessionInput } from "@perfectly/contracts";

const cookiePaths = new Set(["/auth/login", "/auth/register", "/auth/refresh", "/auth/logout", "/users/me/password"]);

const send: Transport = async ({ path, method, data, headers, signal, onProgress }) => {
  if (data instanceof FormData) {
    const multipartHeaders = new Headers(headers);
    multipartHeaders.delete("Content-Type");
    if (onProgress) return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const abort = () => xhr.abort();
      xhr.open(method, __API_BASE__ + path);
      multipartHeaders.forEach((value, name) => xhr.setRequestHeader(name, value));
      xhr.responseType = "json";
      xhr.upload.onprogress = ({ loaded, total, lengthComputable }) => {
        if (lengthComputable) onProgress(Math.round(loaded / total * 100));
      };
      xhr.onload = () => resolve({ statusCode: xhr.status, data: xhr.response ?? { code: xhr.status, message: "上传请求失败", data: null } });
      xhr.onerror = () => reject(new Error("网络请求失败，请稍后重试"));
      xhr.onabort = () => reject(signal?.reason ?? new DOMException("上传已取消", "AbortError"));
      xhr.onloadend = () => signal?.removeEventListener("abort", abort);
      signal?.throwIfAborted();
      signal?.addEventListener("abort", abort, { once: true });
      xhr.send(data);
    });
    const response = await fetch(`${__API_BASE__}${path}`, { method, body: data, headers: multipartHeaders, signal });
    const body = await response.json().catch(() => ({ code: response.status, message: "上传请求失败", data: null }));
    return { statusCode: response.status, data: body };
  }
  try {
    if (cookiePaths.has(path)) {
      const response = await fetch(`${__API_BASE__}${path}`, {
        method, headers, signal, credentials: "include",
        body: data === undefined ? undefined : JSON.stringify(data),
      });
      const body = await response.json().catch(() => ({ code: response.status, message: "请求失败", data: null }));
      return { statusCode: response.status, data: body };
    }
    return await Taro.request<ApiEnvelope<unknown>>({
      url: `${__API_BASE__}${path}`,
      method,
      data,
      header: headers,
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error("网络请求失败，请稍后重试");
  }
};

let access: { session: AuthSession; refreshAfter: number } | undefined;
let refreshing: { sessionId: string; result: Promise<AuthSession> } | undefined;

export function rememberAccess(session?: AuthSession) {
  access = session?.sessionId ? {
    session,
    refreshAfter: Date.now() + Math.max(0, session.expiresIn - 30) * 1000,
  } : undefined;
}

export async function getBrowserSession(sessionId: string, expiredToken?: string): Promise<AuthSession> {
  if (sessionId !== getBrowserSessionId()) throw new Error("登录状态已变化，请重试");
  if (access?.session.sessionId === sessionId && access.refreshAfter > Date.now() && access.session.token !== expiredToken) {
    return access.session;
  }
  if (refreshing?.sessionId === sessionId) return refreshing.result;

  const data: BrowserSessionInput = { sessionId };
  const result = request<AuthSession>({ path: "/auth/refresh", method: "POST", data }).then((session) => {
    if (session.sessionId !== sessionId || getBrowserSessionId() !== sessionId) {
      throw new Error("登录状态已变化，请重试");
    }
    rememberAccess(session);
    return session;
  }).catch((error) => {
    if (error instanceof ApiError && error.statusCode === 401) invalidateSession(sessionId);
    throw error;
  });
  refreshing = { sessionId, result };
  try {
    return await result;
  } finally {
    if (refreshing?.result === result) refreshing = undefined;
  }
}

export function getRequestToken() {
  const sessionId = getBrowserSessionId();
  return sessionId ? getBrowserSession(sessionId).then((session) => session.token) : getSessionKey();
}

export const request = createRequest(
  __MOCK_MODE__
    ? async (options) => (await import("../mocks/browser")).sendMock(options)
    : send,
  {
    getToken: getRequestToken,
    getSessionKey: getSessionKey,
    invalidate: (token) => {
      const sessionId = getBrowserSessionId();
      if (!sessionId) invalidateSession(token);
      else if (access?.session.sessionId === sessionId && access.session.token === token) invalidateSession(sessionId);
    },
    renew: async (sessionKey, expiredToken) => {
      if (getBrowserSessionId() !== sessionKey) return "";
      return (await getBrowserSession(sessionKey, expiredToken)).token;
    },
  },
);
