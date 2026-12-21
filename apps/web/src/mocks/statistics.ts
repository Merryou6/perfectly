import type { ContentStatistics, DailyMetrics, StatisticsDay, StatisticsReport } from "@perfectly/contracts";
import { canManage, dateFilter, MockError, positiveInt, sessionAccount, type MockRoute } from "./router";

// 固定日快照包含平台去重人数。成员可同时属于多个社区。
interface Snapshot {
  users: Record<number, [total: number, added: number, active: number]>;
  sections: Array<[communityId: number, sectionId: number, posts: number, comments: number]>;
}

const snapshots: Record<string, Snapshot> = {
  "2026-12-01": {
    users: { 0: [12000, 8, 7], 1: [126, 3, 4], 2: [68, 2, 4] },
    sections: [[1, 1, 3, 9], [1, 2, 1, 2], [2, 3, 2, 5]],
  },
  "2026-12-02": {
    users: { 0: [12000, 0, 0], 1: [126, 0, 0], 2: [68, 0, 0] },
    sections: [[1, 1, 0, 0], [1, 2, 0, 0], [2, 3, 0, 0]],
  },
  "2026-12-04": {
    users: { 0: [12019, 11, 14], 1: [135, 5, 10], 2: [70, 1, 6] },
    sections: [[1, 1, 6, 13], [1, 2, 2, 6], [2, 3, 4, 8]],
  },
  "2026-12-05": {
    users: { 0: [12025, 6, 9], 1: [139, 4, 7], 2: [72, 2, 4] },
    sections: [[1, 1, 4, 8], [1, 2, 2, 3], [2, 3, 3, 7]],
  },
};

const dayMs = 86400000;

export const statisticsRoutes: MockRoute[] = [
  ["GET", /^\/admin\/statistics$/, (context): StatisticsReport => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const communityId = query.has("communityId") ? positiveInt(query.get("communityId")) : null;
    const community = state.communities.find(({ id }) => id === communityId);
    if (communityId !== null && !community) throw new MockError(404, "社区不存在");
    if (communityId === null ? user.role !== "ADMIN" : !canManage(state, communityId, user)) {
      throw new MockError(403, "没有此范围的统计权限");
    }

    const dateFrom = query.get("dateFrom");
    const dateTo = query.get("dateTo");
    if (!dateFrom || !dateTo) throw new MockError(400, "请填写统计起止日期");
    dateFilter(query);
    // 日期已经过自然日校验。用 UTC 序数遍历日期，避免受主机时区影响。
    const first = Date.parse(dateFrom);
    const last = Date.parse(dateTo);
    if (last - first > 365 * dayMs) throw new MockError(400, "统计时间范围最长为 366 天");
    const days: StatisticsDay[] = [];
    const groups = new Map<number, ContentStatistics>();
    for (let time = first; time <= last; time += dayMs) {
      const date = new Date(time).toISOString().slice(0, 10);
      const snapshot = snapshots[date];
      const users = snapshot?.users[communityId ?? 0];
      let metrics: DailyMetrics | null = null;
      if (users) {
        const [totalUsers, newUsers, activeUsers] = users;
        metrics = { totalUsers, newUsers, activeUsers, posts: 0 };
        for (const [scopeId, sectionId, posts, comments] of snapshot.sections) {
          if (communityId !== null && scopeId !== communityId) continue;
          metrics.posts += posts;
          const id = community ? sectionId : scopeId;
          const name = community ? community.sections.find((item) => item.id === sectionId)?.name :
            state.communities.find((item) => item.id === scopeId)?.name;
          const row = groups.get(id) ?? { id, name: name ?? `历史${community ? "分区" : "社区"} #${id}`, posts: 0, comments: 0 };
          row.posts += posts;
          row.comments += comments;
          groups.set(id, row);
        }
      }
      days.push({ date, metrics });
    }
    return {
      scope: { communityId, name: community?.name ?? "全平台" }, dateFrom, dateTo,
      timezone: "Asia/Shanghai", granularity: "DAY", calculatedAt: "2026-12-05T16:15:00.000Z", source: "MOCK",
      days, breakdown: [...groups.values()],
    };
  }],
];
