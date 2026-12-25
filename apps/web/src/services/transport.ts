import type { ApiEnvelope } from "@perfectly/contracts";

export interface TransportRequest {
  path: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  data?: unknown;
  headers: Record<string, string>;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}

export interface TransportResponse {
  statusCode: number;
  data: ApiEnvelope<unknown>;
}

export type Transport = (request: TransportRequest) => Promise<TransportResponse>;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly code = statusCode,
    readonly requestId?: string,
    readonly communityAccessRequired?: ApiEnvelope<unknown>["communityAccessRequired"],
    readonly issues?: ApiEnvelope<unknown>["issues"],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function createRequest(
  send: Transport,
  { getToken, invalidate, getSessionKey, renew }: {
    getToken: () => string | Promise<string>;
    invalidate: (token: string) => void;
    getSessionKey?: () => string;
    renew?: (sessionKey: string, expiredToken: string) => Promise<string>;
  },
) {
  return async function request<T>({
    path, method = "GET", data, auth = false, signal, onProgress,
  }: {
    path: string;
    method?: TransportRequest["method"];
    data?: unknown;
    auth?: boolean;
    signal?: AbortSignal;
    onProgress?: (percent: number) => void;
  }): Promise<T> {
    signal?.throwIfAborted();
    const sessionKey = auth ? getSessionKey?.() : undefined;
    let token = auth ? await getToken() : "";
    const sendWithToken = () => send({
      path,
      method,
      data,
      signal,
      onProgress,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    signal?.throwIfAborted();
    if (sessionKey !== undefined && getSessionKey?.() !== sessionKey) {
      throw new Error("登录状态已变化，请重试");
    }
    let response = await sendWithToken();
    if (response.statusCode === 401 && token && sessionKey && renew && response.data?.message === "访问令牌已过期") {
      signal?.throwIfAborted();
      const replacement = await renew(sessionKey, token);
      if (replacement) {
        signal?.throwIfAborted();
        token = replacement;
        response = await sendWithToken();
      }
    }
    signal?.throwIfAborted();

    const { statusCode, data: body } = response;
    if (statusCode === 401 && token) {
      invalidate(token);
      throw new ApiError("登录已过期，请重新登录", statusCode, body?.code, body?.requestId);
    }
    if (statusCode < 200 || statusCode >= 300 ||
        !body || typeof body !== "object" || body.code !== 0 || !("data" in body)) {
      throw new ApiError(body?.message || "请求失败，请稍后重试", statusCode, body?.code, body?.requestId, body?.communityAccessRequired, body?.issues);
    }
    return body.data as T;
  };
}
