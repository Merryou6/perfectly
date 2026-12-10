import Taro from "@tarojs/taro";
import { getSessionToken, invalidateSession } from "./session-storage";
import { createRequest, type Transport } from "./transport";
import type { ApiEnvelope } from "@perfectly/contracts";

const send: Transport = async ({ path, method, data, headers, signal }) => {
  if (data instanceof FormData) {
    const multipartHeaders = new Headers(headers);
    multipartHeaders.delete("Content-Type");
    const response = await fetch(`${__API_BASE__}${path}`, { method, body: data, headers: multipartHeaders, signal });
    const body = await response.json().catch(() => ({ code: response.status, message: "上传请求失败", data: null }));
    return { statusCode: response.status, data: body };
  }
  try {
    return await Taro.request<ApiEnvelope<unknown>>({
      url: `${__API_BASE__}${path}`,
      method,
      data,
      header: headers,
    });
  } catch {
    throw new Error("网络请求失败，请稍后重试");
  }
};

export const request = createRequest(
  __MOCK_MODE__
    ? async (options) => (await import("../mocks/browser")).sendMock(options)
    : send,
  { getToken: getSessionToken, invalidate: invalidateSession },
);
