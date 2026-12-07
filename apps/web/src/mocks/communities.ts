import type { CommunityViewerState, JoinCommunityInput } from "@perfectly/contracts";
import { fixtureTime, viewerKey, type MockState } from "./fixtures";
import {
  body, communityById, inputText, paginate, sessionAccount, type MockRoute,
} from "./router";

function summary(state: MockState, communityId: number) {
  const { sections, ...community } = communityById(state, communityId);
  return {
    ...community,
    memberCount: Object.entries(state.viewers).filter(([key, value]) =>
      key.startsWith(`${communityId}:`) && value.membership?.status === "APPROVED",
    ).length,
    postCount: state.posts.filter(({ community, status }) =>
      community.id === communityId && status === "PUBLISHED",
    ).length,
  };
}

export const communityRoutes: MockRoute[] = [
  ["GET", /^\/communities$/, ({ state, query }) =>
    paginate(state.communities.filter(({ status }) => status === "NORMAL")
      .map(({ id }) => summary(state, id)), query)],
  ["GET", /^\/communities\/(\d+)$/, ({ state, params }) => {
    const id = Number(params[1]);
    return { ...summary(state, id), sections: communityById(state, id).sections };
  }],
  ["GET", /^\/communities\/(\d+)\/me$/, (context): CommunityViewerState => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const { id } = communityById(state, Number(params[1]));
    return state.viewers[viewerKey(id, user.id)] ?? { membership: null, joinRequest: null };
  }],
  ["POST", /^\/communities\/(\d+)\/join$/, (context): CommunityViewerState => {
    const { state, params, request } = context;
    const { user } = sessionAccount(context).account;
    const community = communityById(state, Number(params[1]));
    const { reason } = body<JoinCommunityInput>(request);
    if (reason != null) inputText(reason, 255, "申请理由");
    const key = viewerKey(community.id, user.id);
    const current = state.viewers[key] ?? { membership: null, joinRequest: null };
    if (current.membership?.status === "APPROVED") return current;
    const isOwner = community.ownerId === user.id;
    if (isOwner || user.role === "ADMIN" || !community.joinApprovalRequired) {
      state.viewers[key] = {
        membership: { id: current.membership?.id ?? state.nextId++, role: isOwner ? "ADMIN" : "MEMBER", status: "APPROVED" },
        joinRequest: null,
      };
    } else if (current.joinRequest?.status !== "PENDING") {
      state.viewers[key] = {
        membership: current.membership,
        joinRequest: { id: state.nextId++, status: "PENDING", createdAt: fixtureTime },
      };
    }
    return state.viewers[key];
  }],
];
