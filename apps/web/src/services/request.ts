import Taro from "@tarojs/taro";
import { invalidateSession, readSession } from "./session-storage";
import { createRequest, type Transport } from "./transport";
import type { ApiEnvelope } from "@perfectly/contracts";

const send: Transport = async ({ path, method, data, headers }) => {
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
  { getToken: () => readSession().token, invalidate: invalidateSession },
);
