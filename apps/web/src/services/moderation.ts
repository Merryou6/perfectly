/**
 * 审核模块接口层
 * -------------------------------------------------------------
 * 所有 URL 均来自《软件架构文档》表 6-4 与 3.4.2 人工复核过程，页面层不拼 URL。
 *
 * 三个注意点：
 * 1. USE_MOCK：默认 true，便于后端未联调时先跑通；接真机/联调时改 false
 *    或设置环境变量 TARO_APP_USE_MOCK=false。
 * 2. camelize：后端若返回 snake_case（created_at / risk_level），这里统一转成
 *    camelCase，页面层永远按 types/moderation.ts 的字段名取数。
 * 3. 详情兜底：架构文档没有单独定义审核详情接口，这里先按 REST 习惯用
 *    GET /api/moderation/{targetId}?targetType=xxx；若后端未实现，则回落到
 *    列表页缓存到本地的快照，保证页面不白屏。
 */

import Taro from '@tarojs/taro';
import { ENV } from '../config/env';
import { request } from './moderationRequest';
import {
  MOCK_AI_REVIEWS,
  MOCK_COMMUNITIES,
  MOCK_RECORDS,
  mockDetail,
  mockList,
  mockReview,
} from '../mock/moderationMock';
import type {
  AiReviewResult,
  ModerationDetail,
  ModerationItem,
  ModerationQuery,
  PageResult,
  ReviewPayload,
} from '../types/moderation';

/** 是否使用 mock 数据：由 config/env.ts 统一控制（联调时改那里） */
export const USE_MOCK = ENV.USE_MOCK;

/** 详情快照缓存 key：列表点进详情时先存一份，详情接口失败可兜底 */
const CACHE_KEY = 'moderation:lastItem';

/** 深转 camelCase，兼容后端 snake_case 返回 */
function camelize<T>(input: any): T {
  if (Array.isArray(input)) return input.map((one) => camelize(one)) as unknown as T;
  if (input && typeof input === 'object') {
    const out: Record<string, any> = {};
    Object.keys(input).forEach((key) => {
      const camelKey = key.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
      out[camelKey] = camelize(input[key]);
    });
    return out as T;
  }
  return input as T;
}

/**
 * 待人工复核队列（列表）
 * GET /api/moderation?status=PENDING&page=1&pageSize=20
 * 查询参数含状态与分页；社区管理员的作用域由后端 PermissionService 收敛。
 */
export async function listModeration(query: ModerationQuery): Promise<PageResult<ModerationItem>> {
  if (USE_MOCK) return mockList(query) as PageResult<ModerationItem>;

  const data = await request<any>({
    url: '/api/moderation',
    method: 'GET',
    data: {
      status: query.status || 'PENDING',
      targetType: query.targetType,
      communityId: query.communityId,
      from: query.from,
      to: query.to,
      page: query.page,
      pageSize: query.pageSize,
    },
  });
  const normalized = camelize<any>(data);
  if (normalized && Array.isArray(normalized.items) && !normalized.list) {
    normalized.list = normalized.items;
  }
  return normalized as PageResult<ModerationItem>;
}

/**
 * 审核详情：内容快照 + AI 完整结果 + 历史处置记录
 * 说明见文件头第 3 点。
 */
export async function getModerationDetail(
  targetId: number,
  targetType: string,
): Promise<ModerationDetail> {
  if (USE_MOCK) {
    const detail = mockDetail(targetId);
    if (detail) return detail as ModerationDetail;
    throw new Error('未找到该审核对象');
  }

  try {
    const data = await request<any>({
      url: `/api/moderation/${targetId}`,
      method: 'GET',
      data: { targetType },
    });
    return camelize<ModerationDetail>(data);
  } catch (error) {
    // 兜底：用列表页缓存的快照渲染，AI 结果单独再取一次
    const cached = Taro.getStorageSync(CACHE_KEY);
    if (cached && cached.targetId === targetId) {
      const aiReview = await getAiReview(targetId, targetType).catch(() => null);
      return {
        item: camelize<ModerationItem>(cached),
        aiReview,
        records: [],
      };
    }
    throw error;
  }
}

/**
 * 取某对象的 AI 审核结果
 * GET /api/moderation/{targetId}/ai-review
 */
export async function getAiReview(
  targetId: number,
  targetType: string,
): Promise<AiReviewResult | null> {
  if (USE_MOCK) return MOCK_AI_REVIEWS[targetId] || null;

  const data = await request<any>({
    url: `/api/moderation/${targetId}/ai-review`,
    method: 'GET',
    data: { targetType },
  });
  return data ? camelize<AiReviewResult>(data) : null;
}

/**
 * 提交人工复核结论
 * POST /api/moderation/{targetId}/review  body: { targetType, verdict, reason }
 * 后端会再次校验操作者作用域，前端校验只是体验层，不构成安全边界。
 */
export async function reviewTarget(
  targetId: number,
  payload: ReviewPayload,
): Promise<{ success: boolean }> {
  if (USE_MOCK) return mockReview(targetId, payload);

  const data = await request<any>({
    url: `/api/moderation/${targetId}/review`,
    method: 'POST',
    data: payload,
  });
  return (data || { success: true }) as { success: boolean };
}

/** 社区列表，供筛选下拉使用；失败时页面降级为"全部社区" */
export async function listCommunities(): Promise<Array<{ id: number; name: string }>> {
  if (USE_MOCK) return MOCK_COMMUNITIES;

  try {
    const data = await request<any>({
      url: '/api/communities',
      method: 'GET',
      data: { page: 1, pageSize: 100 },
    });
    const list = Array.isArray(data) ? data : data?.list || data?.items || [];
    return list.map((one: any) => ({ id: one.id, name: one.name }));
  } catch (e) {
    return [];
  }
}

/** 把列表项缓存到本地，供详情页兜底 */
export function cacheLastItem(item: ModerationItem): void {
  try {
    Taro.setStorageSync(CACHE_KEY, item);
  } catch (e) {
    // 缓存失败不影响主流程
  }
}

/** 复核完成标记，列表页 useDidShow 时据此刷新 */
export function markNeedRefresh(): void {
  try {
    Taro.setStorageSync('moderation:refresh', '1');
  } catch (e) {
    // ignore
  }
}

export function consumeRefreshFlag(): boolean {
  try {
    const flag = Taro.getStorageSync('moderation:refresh');
    if (flag) {
      Taro.removeStorageSync('moderation:refresh');
      return true;
    }
  } catch (e) {
    // ignore
  }
  return false;
}

/** 仅供测试/演示：重置 mock 记录（真实接口下无意义） */
export { MOCK_RECORDS };
