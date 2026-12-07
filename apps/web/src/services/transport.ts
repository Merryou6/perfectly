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
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function createRequest(
  send: Transport,
  { getToken, invalidate }: {
    getToken: () => string;
    invalidate: (token: string) => void;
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
    const token = auth ? getToken() : "";
    signal?.throwIfAborted();
    const response = await send({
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

    const { statusCode, data: body } = response;
    if (statusCode === 401 && token) {
      invalidate(token);
      throw new ApiError("登录已过期，请重新登录", statusCode, body?.code, body?.requestId);
    }
    if (statusCode < 200 || statusCode >= 300 ||
        !body || typeof body !== "object" || body.code !== 0 || !("data" in body)) {
      throw new ApiError(body?.message || "请求失败，请稍后重试", statusCode, body?.code, body?.requestId);
    }
    return body.data as T;
  };
}
