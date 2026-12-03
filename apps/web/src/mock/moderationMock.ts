/**
 * 审核模块 Mock 数据
 * -------------------------------------------------------------
 * 用途：在后端接口未就绪时先把页面跑通、截图、写实验报告。
 * 打开方式：src/services/moderation.ts 顶部 USE_MOCK = true，或设置环境变量
 *           TARO_APP_USE_MOCK=true。
 * 数据形态与类型定义完全一致，切换真实接口时页面无需改动。
 */

import type {
  AiReviewResult,
  ContentSnapshot,
  ModerationItem,
  ModerationRecord,
  ReviewPayload,
} from '../types/moderation';

/** 生成一个内容快照，减少重复代码 */
function snapshot(
  partial: Partial<ContentSnapshot> & {
    communityId: number;
    communityName: string;
    authorId: number;
    authorName: string;
    excerpt: string;
  },
): ContentSnapshot {
  return {
    sectionId: null,
    sectionName: null,
    title: null,
    body: partial.excerpt,
    attachments: [],
    publishedAt: '2026-11-29T20:12:00+08:00',
    visibleState: 'VISIBLE',
    ...partial,
  };
}

/** 8 条待人工复核队列，覆盖高/中/低风险、多内容类型、AI 各类状态 */
export const MOCK_ITEMS: ModerationItem[] = [
  {
    id: 9001,
    targetType: 'POST',
    targetId: 501,
    status: 'PENDING',
    source: 'AI',
    riskLevel: 'HIGH',
    aiLabels: ['涉政敏感', '影射'],
    aiRecommendation: 'REVIEW',
    aiStatus: 'SUCCESS',
    createdAt: '2026-11-29T20:12:00+08:00',
    hitRules: ['RULE_POLITICS_01'],
    snapshot: snapshot({
      communityId: 12,
      communityName: '深大计算机 2024 级',
      sectionId: 3,
      sectionName: '灌水区',
      authorId: 1024,
      authorName: '不想写作业',
      title: '这个课程安排真的合理吗',
      excerpt:
        '课程作业量突然翻倍，周末也要交，感觉安排非常不合理……（后续 200 字略）',
      attachments: [
        {
          id: 7001,
          kind: 'IMAGE',
          url: 'https://picsum.photos/seed/moderation1/720/480',
          name: '截图_20261129.png',
        },
      ],
    }),
  },
  {
    id: 9002,
    targetType: 'COMMENT',
    targetId: 772,
    status: 'PENDING',
    source: 'AI',
    riskLevel: 'MEDIUM',
    aiLabels: ['广告导流'],
    aiRecommendation: 'HIDE',
    aiStatus: 'SUCCESS',
    createdAt: '2026-11-29T18:03:00+08:00',
    hitRules: ['RULE_AD_02'],
    snapshot: snapshot({
      communityId: 12,
      communityName: '深大计算机 2024 级',
      sectionId: 5,
      sectionName: '课程交流',
      authorId: 1088,
      authorName: '考研上岸ing',
      excerpt: '需要课程资料可以私我，价格便宜，vx：xxxxxx',
      publishedAt: '2026-11-29T18:01:00+08:00',
    }),
  },
  {
    id: 9003,
    targetType: 'COMMENT_ATTACHMENT',
    targetId: 883,
    status: 'PENDING',
    source: 'RULE',
    riskLevel: 'HIGH',
    aiLabels: ['违规图片'],
    aiRecommendation: 'DELETE',
    aiStatus: 'FALLBACK',
    createdAt: '2026-11-28T22:40:00+08:00',
    hitRules: ['RULE_IMAGE_NSFW_01'],
    snapshot: snapshot({
      communityId: 21,
      communityName: '摄影爱好者协会',
      sectionId: 8,
      sectionName: '作品分享',
      authorId: 1177,
      authorName: '光影猎人',
      excerpt: '（图片评论，正文为空）',
      attachments: [
        {
          id: 7002,
          kind: 'IMAGE',
          url: 'https://picsum.photos/seed/moderation2/720/480',
          name: 'IMG_20261128.jpg',
        },
      ],
      publishedAt: '2026-11-28T22:38:00+08:00',
    }),
  },
  {
    id: 9004,
    targetType: 'POST',
    targetId: 690,
    status: 'PENDING',
    source: 'AI',
    riskLevel: 'LOW',
    aiLabels: ['轻微攻击性表达'],
    aiRecommendation: 'PASS',
    aiStatus: 'TIMEOUT',
    createdAt: '2026-11-28T15:10:00+08:00',
    hitRules: [],
    snapshot: snapshot({
      communityId: 33,
      communityName: '校园二手交易',
      sectionId: 2,
      sectionName: '数码转让',
      authorId: 1201,
      authorName: '毕业清仓',
      title: '出二手显示器，价格可谈',
      excerpt: '显示器用了两年，成色还行，价格可谈。（含一段争议性措辞）',
      publishedAt: '2026-11-28T15:05:00+08:00',
    }),
  },
  {
    id: 9005,
    targetType: 'CHANNEL_MESSAGE',
    targetId: 344,
    status: 'PENDING',
    source: 'RULE',
    riskLevel: 'MEDIUM',
    aiLabels: ['刷屏'],
    aiRecommendation: 'HIDE',
    aiStatus: 'INVALID_OUTPUT',
    createdAt: '2026-11-28T11:26:00+08:00',
    hitRules: ['RULE_SPAM_03'],
    snapshot: snapshot({
      communityId: 12,
      communityName: '深大计算机 2024 级',
      sectionId: null,
      sectionName: null,
      authorId: 1330,
      authorName: '刷屏选手',
      excerpt: 'AAAAAAAAAAAA（重复 60 次）',
      publishedAt: '2026-11-28T11:20:00+08:00',
    }),
  },
  {
    id: 9006,
    targetType: 'POST',
    targetId: 512,
    status: 'HIDE',
    source: 'MANUAL',
    riskLevel: 'MEDIUM',
    aiLabels: ['广告导流'],
    aiRecommendation: 'HIDE',
    aiStatus: 'SUCCESS',
    createdAt: '2026-11-27T19:02:00+08:00',
    hitRules: ['RULE_AD_02'],
    snapshot: snapshot({
      communityId: 12,
      communityName: '深大计算机 2024 级',
      sectionId: 5,
      sectionName: '课程交流',
      authorId: 1099,
      authorName: '兼职接单',
      title: '接各种代做，价格从优',
      excerpt: '接各种代做，价格从优……',
      visibleState: 'HIDDEN',
      publishedAt: '2026-11-27T18:50:00+08:00',
    }),
  },
  {
    id: 9007,
    targetType: 'COMMENT',
    targetId: 601,
    status: 'DELETE',
    source: 'MANUAL',
    riskLevel: 'HIGH',
    aiLabels: ['人身攻击'],
    aiRecommendation: 'DELETE',
    aiStatus: 'SUCCESS',
    createdAt: '2026-11-26T21:15:00+08:00',
    hitRules: [],
    snapshot: snapshot({
      communityId: 21,
      communityName: '摄影爱好者协会',
      sectionId: 8,
      sectionName: '作品分享',
      authorId: 1444,
      authorName: '杠精本精',
      excerpt: '（涉及人身攻击的评论，已删除）',
      visibleState: 'DELETED',
      publishedAt: '2026-11-26T21:12:00+08:00',
    }),
  },
  {
    id: 9008,
    targetType: 'FILE',
    targetId: 77,
    status: 'PENDING',
    source: 'AI',
    riskLevel: 'LOW',
    aiLabels: ['未知来源文件'],
    aiRecommendation: 'REVIEW',
    aiStatus: 'ERROR',
    createdAt: '2026-11-26T09:30:00+08:00',
    hitRules: ['RULE_FILE_EXT_02'],
    snapshot: snapshot({
      communityId: 33,
      communityName: '校园二手交易',
      sectionId: 1,
      sectionName: '公告',
      authorId: 1502,
      authorName: '资源分享者',
      excerpt: '上传文件 复习资料.zip',
      attachments: [
        {
          id: 7003,
          kind: 'FILE',
          url: 'https://example.com/files/review.zip',
          name: '复习资料.zip',
        },
      ],
      publishedAt: '2026-11-26T09:28:00+08:00',
    }),
  },
];

/** AI 结果，按 targetId 索引；列表只给摘要，详情页要完整对象 */
export const MOCK_AI_REVIEWS: Record<number, AiReviewResult> = {
  501: {
    id: 3001,
    targetType: 'POST',
    targetId: 501,
    riskLevel: 'HIGH',
    labels: ['涉政敏感', '影射'],
    recommendation: 'REVIEW',
    rationale:
      '文本中包含对公共事件的影射性表述，按规则库 RULE_POLITICS_01 命中高风险，建议人工复核后再决定是否保留。',
    provider: 'ark',
    modelName: 'doubao-pro-32k / 2026-09',
    latencyMs: 412,
    status: 'SUCCESS',
    createdAt: '2026-11-29T20:12:03+08:00',
  },
  772: {
    id: 3002,
    targetType: 'COMMENT',
    targetId: 772,
    riskLevel: 'MEDIUM',
    labels: ['广告导流'],
    recommendation: 'HIDE',
    rationale: '包含站外联系方式与交易意图，属于社区禁止的导流广告。',
    provider: 'ark',
    modelName: 'doubao-lite-32k / 2026-09',
    latencyMs: 287,
    status: 'SUCCESS',
    createdAt: '2026-11-29T18:03:02+08:00',
  },
  883: {
    id: 3003,
    targetType: 'COMMENT_ATTACHMENT',
    targetId: 883,
    riskLevel: 'HIGH',
    labels: ['违规图片'],
    recommendation: 'DELETE',
    rationale: '图片模型未返回有效结果，已降级为规则判定：命中图片违规规则。',
    provider: 'ark',
    modelName: 'vision-lite / 2026-08',
    latencyMs: 0,
    status: 'FALLBACK',
    createdAt: '2026-11-28T22:40:01+08:00',
  },
  690: {
    id: 3004,
    targetType: 'POST',
    targetId: 690,
    riskLevel: 'LOW',
    labels: ['轻微攻击性表达'],
    recommendation: 'PASS',
    rationale: '模型调用超时，结论来自降级规则；命中仅提示级规则。',
    provider: 'ark',
    modelName: 'doubao-pro-32k / 2026-09',
    latencyMs: 15000,
    status: 'TIMEOUT',
    createdAt: '2026-11-28T15:10:15+08:00',
  },
};

/** 历史处置记录：自动决策与人工记录共存，人工不覆盖自动 */
export const MOCK_RECORDS: Record<number, ModerationRecord[]> = {
  501: [
    {
      id: 8001,
      targetType: 'POST',
      targetId: 501,
      source: 'AI',
      result: 'PENDING',
      aiReviewResultId: 3001,
      reason: 'AI 高风险，转入人工复核',
      reviewerId: null,
      reviewedAt: null,
      createdAt: '2026-11-29T20:12:03+08:00',
    },
  ],
  512: [
    {
      id: 8010,
      targetType: 'POST',
      targetId: 512,
      source: 'AI',
      result: 'PENDING',
      aiReviewResultId: 3002,
      reason: 'AI 判定广告导流',
      reviewerId: null,
      reviewedAt: null,
      createdAt: '2026-11-27T19:00:00+08:00',
    },
    {
      id: 8011,
      targetType: 'POST',
      targetId: 512,
      source: 'MANUAL',
      result: 'HIDE',
      aiReviewResultId: 3002,
      reason: '确认导流广告，隐藏处理，已通知作者可申诉',
      reviewerId: 2001,
      reviewedAt: '2026-11-27T19:02:11+08:00',
      createdAt: '2026-11-27T19:02:11+08:00',
    },
  ],
};

/** 社区列表 mock，供筛选下拉使用 */
export const MOCK_COMMUNITIES = [
  { id: 12, name: '深大计算机 2024 级' },
  { id: 21, name: '摄影爱好者协会' },
  { id: 33, name: '校园二手交易' },
];

/** mock 内存副本，支持"复核后状态变化"，让页面看起来是活的 */
let store: ModerationItem[] = MOCK_ITEMS.map((item) => ({ ...item }));

export function mockList(params: {
  status?: string;
  targetType?: string;
  communityId?: number | string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}) {
  store = store.map((item) => ({ ...item }));
  const filtered = store.filter((item) => {
    if (params.status && params.status !== 'ALL' && item.status !== params.status) return false;
    if (params.targetType && params.targetType !== 'ALL' && item.targetType !== params.targetType) return false;
    if (
      params.communityId &&
      params.communityId !== 'ALL' &&
      Number(params.communityId) !== item.snapshot.communityId
    ) {
      return false;
    }
    if (params.from && item.createdAt.slice(0, 10) < params.from) return false;
    if (params.to && item.createdAt.slice(0, 10) > params.to) return false;
    return true;
  });
  const start = (params.page - 1) * params.pageSize;
  return {
    list: filtered.slice(start, start + params.pageSize),
    total: filtered.length,
    page: params.page,
    pageSize: params.pageSize,
  };
}

export function mockDetail(targetId: number) {
  const item = store.find((one) => one.targetId === targetId);
  if (!item) return null;
  return {
    item,
    aiReview: MOCK_AI_REVIEWS[targetId] || null,
    records: MOCK_RECORDS[targetId] || [
      {
        id: 8999,
        targetType: item.targetType,
        targetId,
        source: item.source,
        result: 'PENDING',
        reason: '命中规则后转入人工复核',
        reviewerId: null,
        reviewedAt: null,
        createdAt: item.createdAt,
      },
    ],
  };
}

export function mockReview(targetId: number, payload: ReviewPayload) {
  store = store.map((item) => {
    if (item.targetId !== targetId) return item;
    // 联动更新可见状态，和真实后端 review 接口的行为保持一致
    const visibleState =
      payload.verdict === 'HIDE' ? 'HIDDEN' : payload.verdict === 'DELETE' ? 'DELETED' : 'VISIBLE';
    return { ...item, status: payload.verdict, snapshot: { ...item.snapshot, visibleState } };
  });
  const item = store.find((one) => one.targetId === targetId);
  if (item) {
    const records = MOCK_RECORDS[targetId] || [];
    MOCK_RECORDS[targetId] = [
      {
        id: 9000 + records.length,
        targetType: payload.targetType,
        targetId,
        source: 'MANUAL',
        result: payload.verdict,
        reason: payload.reason,
        reviewerId: 2001,
        reviewedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      },
      ...records,
    ];
  }
  return { success: true };
}
