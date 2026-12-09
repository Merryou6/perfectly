import type { CommunityDetail, CommunityViewerState, JoinCommunityInput, User } from "@perfectly/contracts";
import { viewerKey, type MockState } from "./fixtures";
import { summarizeCommunity } from "./admin-support";
import { effectiveRules } from "./community-admin";
import { notify } from "./notification-events";
import {
  body, communityById, inputText, membershipOf, MockError, paginate, sessionAccount, type MockRoute,
} from "./router";

function summary(state: MockState, communityId: number) {
  return summarizeCommunity(state, communityById(state, communityId));
}

function viewerState(state: MockState, community: CommunityDetail, user: User): CommunityViewerState {
  const current = state.viewers[viewerKey(community.id, user.id)] ?? { membership: null, joinRequest: null };
  if (current.membership?.status !== "APPROVED") return current;
  return {
    ...current,
    leave: community.ownerId === user.id || current.membership.role === "ADMIN"
      ? { allowed: false, reason: "请先移交社区管理职责再退出。" }
      : { allowed: true },
  };
}

export const communityRoutes: MockRoute[] = [
  ["GET", /^\/communities$/, ({ state, query }) =>
    paginate(state.communities.filter(({ status }) => status === "NORMAL")
      .map(({ id }) => summary(state, id)), query)],
  ["GET", /^\/communities\/(\d+)$/, ({ state, params }) => {
    const id = Number(params[1]);
    const sections = [...communityById(state, id).sections].sort(
      (first, second) => first.sortOrder - second.sortOrder || first.id - second.id,
    );
    return { ...summary(state, id), sections: sections.map((section) => ({ ...section, postingRules: effectiveRules(state, section) })) };
  }],
  ["GET", /^\/communities\/(\d+)\/me$/, (context): CommunityViewerState => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    return viewerState(state, communityById(state, Number(params[1])), user);
  }],
  ["POST", /^\/communities\/(\d+)\/join$/, (context): CommunityViewerState => {
    const { state, params, request } = context;
    const { user } = sessionAccount(context).account;
    const community = communityById(state, Number(params[1]));
    const { reason } = body<JoinCommunityInput>(request);
    const message = reason == null ? null : inputText(reason, 255, "申请理由") || null;
    const key = viewerKey(community.id, user.id);
    const current = state.viewers[key] ?? { membership: null, joinRequest: null };
    if (current.membership?.status === "APPROVED") return viewerState(state, community, user);
    const isOwner = community.ownerId === user.id;
    if (isOwner || user.role === "ADMIN" || !community.joinApprovalRequired) {
      state.viewers[key] = {
        membership: { id: current.membership?.id ?? state.nextId++, role: isOwner ? "ADMIN" : "MEMBER", status: "APPROVED" },
        joinRequest: null,
      };
      if (!isOwner && user.role !== "ADMIN") notify(state, community.ownerId, {
        kind: "JOIN_RESULT", title: "社区有新成员", message: `${user.displayName} 加入了「${community.name}」。`,
        target: { type: "COMMUNITY", communityId: community.id },
      });
    } else if (current.joinRequest?.status !== "PENDING") {
      const joinRequest = { id: state.nextId++, status: "PENDING" as const, createdAt: new Date().toISOString(), reason: message };
      state.viewers[key] = {
        membership: current.membership,
        joinRequest,
      };
      for (const { user: reviewer } of state.accounts) {
        const membership = membershipOf(state, community.id, reviewer.id);
        if (reviewer.status === "ACTIVE" && (community.ownerId === reviewer.id ||
            (membership?.status === "APPROVED" && membership.role === "ADMIN"))) {
          notify(state, reviewer.id, { kind: "JOIN_REQUEST", title: "收到社区加入申请",
            message: `${user.displayName} 申请加入「${community.name}」。`,
            target: { type: "JOIN_REQUEST", communityId: community.id, requestId: joinRequest.id } });
        }
      }
    }
    return viewerState(state, community, user);
  }],
  ["POST", /^\/communities\/(\d+)\/leave$/, (context): CommunityViewerState => {
    const { state, params, request } = context;
    const { user } = sessionAccount(context).account;
    const community = communityById(state, Number(params[1]));
    if (Object.keys(body<object>(request)).length) throw new MockError(400, "退出社区无需提交资料");
    const current = viewerState(state, community, user);
    if (current.membership?.status === "LEFT" && current.membership.exitReason === "VOLUNTARY") return current;
    if (current.membership?.status !== "APPROVED") throw new MockError(409, "当前没有可退出的成员关系");
    if (!current.leave?.allowed) throw new MockError(403, current.leave?.reason ?? "当前无法退出社区");
    const exited: CommunityViewerState = {
      membership: { ...current.membership, status: "LEFT", exitReason: "VOLUNTARY" },
      joinRequest: null,
    };
    state.viewers[viewerKey(community.id, user.id)] = exited;
    return exited;
  }],
];
