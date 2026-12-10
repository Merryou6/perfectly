export interface StatisticsQuery {
  communityId?: number;
  dateFrom: string;
  dateTo: string;
}

export interface DailyMetrics {
  totalUsers: number | null;
  newUsers: number;
  activeUsers: number;
  posts: number;
}

export interface StatisticsDay {
  date: string;
  metrics: DailyMetrics | null;
}

export interface ContentStatistics {
  id: number;
  name: string;
  posts: number;
  comments: number;
}

export interface StatisticsReport {
  scope: { communityId: number | null; name: string };
  dateFrom: string;
  dateTo: string;
  timezone: "Asia/Shanghai";
  granularity: "DAY";
  calculatedAt: string;
  source: "MOCK" | "SERVICE";
  days: StatisticsDay[];
  breakdown: ContentStatistics[];
  totals?: { users: number; newUsers: number; activeUsers: number; posts: number; comments: number };
}
