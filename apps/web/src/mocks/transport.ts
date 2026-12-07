import type { Transport, TransportRequest, TransportResponse } from "../services/transport";
import { authRoutes } from "./auth";
import { cardRoutes } from "./cards";
import { communityRoutes } from "./communities";
import { createFixtures, type MockState } from "./fixtures";
import { postRoutes } from "./posts";
import { MockError } from "./router";

const routes = [...authRoutes, ...communityRoutes, ...postRoutes, ...cardRoutes];

export interface MockScenario {
  method: TransportRequest["method"];
  path: string;
  delayMs?: number;
  failure?: { status: number; message: string } | "network" | "timeout";
}

export class UnhandledMockRequest extends Error {
  constructor(request: TransportRequest) {
    super(`未注册的模拟请求：${request.method} ${request.path}`);
    this.name = "UnhandledMockRequest";
  }
}

export function createMockTransport({
  initialState = createFixtures(),
  onWrite = () => {},
  onUnhandled = () => {},
}: {
  initialState?: MockState;
  onWrite?: (state: MockState) => void;
  onUnhandled?: (error: UnhandledMockRequest) => void;
} = {}) {
  let state = initialState;
  let requestId = 0;
  let scenarios: MockScenario[] = [];
  let generation = 0;

  const send: Transport = async (request) => {
    const id = `mock-${++requestId}`;
    const queryStart = request.path.indexOf("?");
    const pathname = queryStart < 0 ? request.path : request.path.slice(0, queryStart);
    const query = new URLSearchParams(queryStart < 0 ? "" : request.path.slice(queryStart + 1));
    const route = routes.find(([method, pattern]) => method === request.method && pattern.test(pathname));
    if (!route) {
      const error = new UnhandledMockRequest(request);
      onUnhandled(error);
      throw error;
    }

    const scenarioIndex = scenarios.findIndex(({ path, method }) =>
      request.method === method && (path.includes("?") ? request.path === path : pathname === path),
    );
    const [scenario] = scenarioIndex < 0 ? [] : scenarios.splice(scenarioIndex, 1);
    const requestGeneration = generation;
    if (scenario?.delayMs) await new Promise((resolve) => setTimeout(resolve, scenario.delayMs));
    if (requestGeneration !== generation) throw new Error("模拟数据已重置，请重新请求");
    if (scenario?.failure === "network") throw new Error("网络请求失败，请稍后重试");
    if (scenario?.failure === "timeout") throw new Error("请求超时，请稍后重试");

    const errorResponse = (status: number, message: string): TransportResponse => ({
      statusCode: status,
      data: { code: status, message, data: null, requestId: id },
    });
    if (scenario?.failure) return errorResponse(scenario.failure.status, scenario.failure.message);

    try {
      const [, pattern, handler] = route;
      const result = handler({ state, request, query, params: pattern.exec(pathname)! });
      const data = result instanceof Promise ? await result : result;
      if (requestGeneration !== generation) throw new Error("模拟数据已重置，请重新请求");
      if (request.method !== "GET") onWrite(state);
      return {
        statusCode: request.method === "POST" ? 201 : 200,
        data: { code: 0, message: "success", data: structuredClone(data), requestId: id },
      };
    } catch (error) {
      if (!(error instanceof MockError)) throw error;
      return errorResponse(error.status, error.message);
    }
  };

  return {
    send,
    enqueue: (scenario: MockScenario) => { scenarios.push(scenario); },
    reset: () => {
      generation++;
      requestId = 0;
      scenarios = [];
      state = createFixtures();
      onWrite(state);
    },
  };
}
