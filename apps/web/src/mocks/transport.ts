import { decorationRoutes } from "./decoration";
import type { Transport, TransportRequest, TransportResponse } from "../services/transport";
import { authRoutes } from "./auth";
import { memberProfileRoutes } from "./member-profile";
import { cardRoutes } from "./cards";
import { communityRoutes } from "./communities";
import { communityAdminRoutes } from "./community-admin";
import { createFixtures, type MockState } from "./fixtures";
import { fileRoutes, type MediaScenario } from "./files";
import { interactionRoutes } from "./interactions";
import { inMemoryMedia, type MediaStorage } from "./media-storage";
import { postRoutes } from "./posts";
import { platformAdminRoutes } from "./platform-admin";
import { moderationRoutes } from "./moderation";
import { socialRoutes } from "./social";
import { specialPostRoutes } from "./special-posts";
import { channelRoutes } from "./channels";
import { customizationRoutes } from "./customization";
import { eventHookRoutes } from "./event-hooks";
import { statisticsRoutes } from "./statistics";
import type { ModerationScenario } from "./moderation-engine";
import { isPublicPost, MockError, requireCommunityContent, sessionAccount, type MockContext } from "./router";
import { wait } from "./wait";

const routes = [...decorationRoutes, ...authRoutes, ...memberProfileRoutes, ...communityRoutes, ...communityAdminRoutes, ...platformAdminRoutes, ...moderationRoutes,
  ...postRoutes, ...interactionRoutes, ...specialPostRoutes, ...cardRoutes, ...fileRoutes, ...socialRoutes,
  ...channelRoutes, ...customizationRoutes, ...eventHookRoutes, ...statisticsRoutes];

const communityReads = /^\/communities\/(\d+)\/(?:announcements|sections|members|files|channels|channel-directory|leaderboards|profile-card\/\d+|pages\/[\w-]+(?:\/card-data\/[\w-]+)?)$/;
const postContent = /^\/posts\/(\d+)\/(?:interaction|comments|poll|score|qa|prediction|lottery)(?:\/.*)?$/;

function checkCommunityContent(path: string, context: MockContext) {
  const community = context.request.method === "GET" ? communityReads.exec(path) : null;
  if (community) requireCommunityContent(context, Number(community[1]));
  const post = postContent.exec(path);
  if (post) {
    if (context.request.method !== "GET") sessionAccount(context);
    const resource = context.state.posts.find((item) => item.id === Number(post[1]) && isPublicPost(context.state, item));
    if (resource) requireCommunityContent(context, resource.community.id);
  }
}

export interface MockScenario {
  method: TransportRequest["method"];
  path: string;
  delayMs?: number;
  media?: MediaScenario;
  moderation?: ModerationScenario;
  invalidCardGeneration?: boolean;
  channel?: { dropAck?: boolean; reorderEvents?: boolean };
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
  media = inMemoryMedia(),
  onWrite = () => {},
  onUnhandled = () => {},
}: {
  initialState?: MockState;
  media?: MediaStorage;
  onWrite?: (state: MockState) => void;
  onUnhandled?: (error: UnhandledMockRequest) => void;
} = {}) {
  let state = initialState;
  let requestId = 0;
  let scenarios: MockScenario[] = [];
  let resetSignal = new AbortController();

  const send: Transport = async (incoming) => {
    const signal = incoming.signal ? AbortSignal.any([incoming.signal, resetSignal.signal]) : resetSignal.signal;
    const request = { ...incoming, signal };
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
    if (scenario?.delayMs) await wait(scenario.delayMs, signal);
    signal.throwIfAborted();
    if (scenario?.failure === "network") throw new Error("网络请求失败，请稍后重试");
    if (scenario?.failure === "timeout") throw new Error("请求超时，请稍后重试");

    const errorResponse = (status: number, message: string, communityId?: number): TransportResponse => ({
      statusCode: status,
      data: { code: status, message, data: null, requestId: id,
        ...(communityId !== undefined && { communityAccessRequired: { communityId } }) },
    });
    if (scenario?.failure) return errorResponse(scenario.failure.status, scenario.failure.message);

    try {
      const [, pattern, handler] = route;
      let mutatedRead = false;
      const context: MockContext = { state, request, query, params: pattern.exec(pathname)!, media,
        mediaScenario: scenario?.media, moderationScenario: scenario?.moderation,
        invalidCardGeneration: scenario?.invalidCardGeneration, persistRead: () => { mutatedRead = true; } };
      checkCommunityContent(pathname, context);
      const result = handler(context);
      const data = result instanceof Promise ? await result : result;
      signal.throwIfAborted();
      if (request.method !== "GET" || mutatedRead) onWrite(state);
      if (scenario?.channel?.dropAck && request.method === "POST" && /^\/channels\/\d+\/messages$/.test(pathname)) {
        throw new Error("消息确认超时，请重试");
      }
      if (scenario?.channel?.reorderEvents && request.method === "GET" && /^\/channels\/\d+\/events$/.test(pathname)) {
        const eventPage = data as import("@perfectly/contracts").ChannelEvents;
        eventPage.events = [...eventPage.events].reverse().concat(eventPage.events.slice(0, 1));
      }
      return {
        statusCode: request.method === "POST" ? 201 : 200,
        data: { code: 0, message: "success", data: structuredClone(data), requestId: id },
      };
    } catch (error) {
      if (!(error instanceof MockError)) throw error;
      if (error.persist) onWrite(state);
      return errorResponse(error.status, error.message, error.communityId);
    }
  };

  return {
    send,
    enqueue: (scenario: MockScenario) => { scenarios.push(scenario); },
    reset: async () => {
      resetSignal.abort(new Error("模拟数据已重置，请重新请求"));
      resetSignal = new AbortController();
      requestId = 0;
      scenarios = [];
      const files = Object.keys(state.files ?? {}).map(Number);
      state = createFixtures();
      onWrite(state);
      await Promise.all(files.map((id) => media.remove(id)));
    },
  };
}
