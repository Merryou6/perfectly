import type { CommunityAnnouncement, CommunityDetail, CommunityViewerState, JoinCommunityInput, PublishCommunityAnnouncementInput, User } from "@perfectly/contracts";
import { viewerKey, type MockState } from "./fixtures";
import { fields, recordAction, requiredText, summarizeCommunity } from "./admin-support";
import { effectiveRules } from "./community-admin";
import { notify } from "./notification-events";
import {
  body, canManage, canReadCommunity, communityById, inputText, membershipOf, MockError, optionalViewer, paginate, sessionAccount, type MockRoute,
} from "./router";

export const cityAnnouncements: CommunityAnnouncement[] = [
  { id: 7, createdAt: "2026-12-23T02:30:00.000Z", text: "本周六一起走老城河岸线\n\n周六上午 9 点在望江桥北侧集合，沿河步行约 4 公里，预计 11 点半到达旧码头。中途会在桥下平台停留，可以带相机记录冬天的河岸。\n\n遇雨顺延，新的集合时间会在社区公告更新。" },
  { id: 6, createdAt: "2026-12-20T07:00:00.000Z", text: "路线推荐分区新增无障碍路线标注\n\n分享路线时，可以在正文注明坡道、台阶和公共卫生间的位置，方便需要的朋友提前规划。" },
  { id: 5, createdAt: "2026-12-16T06:00:00.000Z", text: "十二月街巷摄影征集已开放\n\n欢迎在随手分享分区发布本月拍到的街巷照片，每张照片可以附上拍摄地点和日期。" },
  { id: 4, createdAt: "2026-12-10T03:00:00.000Z", text: "社区云盘已更新冬季步行地图\n\n地图标出了沿途的休息点和公交站，出发前可在云盘保存一份。" },
  { id: 3, createdAt: "2026-12-05T05:00:00.000Z", text: "夜间步行活动调整集合地点\n\n集合地点改为车站东广场，开始时间仍为晚上 7 点。" },
  { id: 2, createdAt: "2026-11-29T09:00:00.000Z", text: "十一月路线汇总已更新\n\n本月新增了三条已经走完的路线，里程和用时已补在各篇路线帖里。" },
  { id: 1, createdAt: "2026-11-24T02:00:00.000Z", text: "欢迎来到城市漫游\n\n欢迎分享你走过的街巷和想再去一次的地方。路线建议可以发到路线推荐分区。" },
];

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
      .map(({ id }) => ({ ...summary(state, id), memberCount: 0, postCount: 0 })), query)],
  ["GET", /^\/communities\/(\d+)$/, (context) => {
    const { state, params } = context;
    const id = Number(params[1]);
    const detail = summary(state, id);
    if (!canReadCommunity(state, id, optionalViewer(context))) {
      return { ...detail, memberCount: 0, postCount: 0, sections: [], canReadContent: false };
    }
    const sections = [...communityById(state, id).sections].sort(
      (first, second) => first.sortOrder - second.sortOrder || first.id - second.id,
    );
    return { ...detail, canReadContent: true, sections: sections.map((section) => ({ ...section, postingRules: effectiveRules(state, section) })) };
  }],
  ["GET", /^\/communities\/(\d+)\/announcements$/, ({ state, params, query }) => {
    const { id } = communityById(state, Number(params[1]));
    const published = (state.publishedAnnouncements?.[id] ?? []).map(({ announcement }) => announcement);
    return paginate(id === 1 ? [...published, ...cityAnnouncements] : published, query);
  }],
  ["POST", /^\/communities\/(\d+)\/announcements$/, (context) => {
    const { state, params } = context;
    const { user } = sessionAccount(context).account;
    const { id } = communityById(state, Number(params[1]));
    if (!canManage(state, id, user)) throw new MockError(403, "只有社区管理员可以执行此操作");
    const input = fields<PublishCommunityAnnouncementInput>(context, "text", "clientRequestId");
    const text = requiredText(input.text, 255, "公告内容");
    const { clientRequestId } = input;
    if (typeof clientRequestId !== "string" || !/^[a-f\d]{32}$/u.test(clientRequestId)) {
      throw new MockError(400, "公告请求编号无效");
    }
    const published = ((state.publishedAnnouncements ??= {})[id] ??= []);
    const previous = published.find((row) => row.clientRequestId === clientRequestId && row.actorId === user.id);
    if (previous) {
      if (previous.announcement.text !== text) throw new MockError(409, "此发布请求已使用其他公告内容");
      return previous.announcement;
    }
    const announcement = { id: state.nextId++, text, createdAt: new Date().toISOString() };
    published.unshift({ announcement, actorId: user.id, clientRequestId });
    recordAction(state, id, user, "PUBLISH_ANNOUNCEMENT", "#" + announcement.id);
    return announcement;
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
    if (current.joinRequest?.status === "PENDING") return current;
    const isOwner = community.ownerId === user.id;
    if (!community.joinApprovalRequired) {
      state.viewers[key] = {
        membership: { id: current.membership?.id ?? state.nextId++, role: isOwner ? "ADMIN" : "MEMBER", status: "APPROVED" },
        joinRequest: null,
      };
      if (!isOwner && user.role !== "ADMIN") notify(state, community.ownerId, {
        kind: "JOIN_RESULT", title: "社区有新成员", message: `${user.displayName} 加入了「${community.name}」。`,
        target: { type: "COMMUNITY", communityId: community.id },
      });
    } else {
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
