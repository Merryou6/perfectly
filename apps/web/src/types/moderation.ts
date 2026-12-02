/**
 * 内容审核与人工复核 —— 类型定义
 * 依据：《软件架构文档 V0.6》表 2-21 ModerationRecord、表 2-23 AiReviewResult、
 *       表 6-4 管理与扩展能力接口，以及《用户故事文档 V1.3》ID1000263。
 *
 * 约定：
 * 1. 这里的字段名即前端消费的字段名；若后端 Prisma 模型用 snake_case，
 *    请在 services/moderation.ts 的 adapt 函数里统一转换，页面层不改。
 * 2. 所有时间是 ISO8601 字符串（后端 DateTime 序列化结果），前端只负责展示与传参。
 */

/** 被审核对象类型（表 2-21 targetType 取值） */
export type ModerationTargetType =
  | 'POST'
  | 'COMMENT'
  | 'COMMENT_ATTACHMENT'
  | 'CHANNEL_MESSAGE'
  | 'FILE'
  | 'USER';

/** 审核来源（表 2-21 source）：人工 / 规则 / AI 自动 */
export type ModerationSource = 'MANUAL' | 'RULE' | 'AI';

/**
 * 审核结论（表 2-21 result）
 * PASS   = 通过（内容保持可见）
 * HIDE   = 隐藏（用户端不可见，可恢复，对应"驳回"）
 * DELETE = 删除（用户端不可见且标记删除）
 * PENDING= 待处理（进入人工复核队列）
 */
export type Verdict = 'PASS' | 'HIDE' | 'DELETE' | 'PENDING';

/** 风险等级（表 2-23 riskLevel） */
export type RiskLevel = 'HIGH' | 'MEDIUM' | 'LOW';

/** 模型调用状态（表 2-23 status），FALLBACK 表示降级为规则判定 */
export type AiReviewStatus =
  | 'SUCCESS'
  | 'TIMEOUT'
  | 'ERROR'
  | 'INVALID_OUTPUT'
  | 'FALLBACK';

/** AI 审核结果（表 2-23 AiReviewResult） */
export interface AiReviewResult {
  id: number;
  targetType: ModerationTargetType;
  targetId: number;
  riskLevel: RiskLevel;
  /** 模型返回的内容标签数组，例如 ["涉政","广告"] */
  labels: string[];
  /** 处理建议：PASS / REVIEW / DELETE 等，展示为中文文案 */
  recommendation: string;
  /** 模型给出的判断理由（rationale 字段） */
  rationale: string;
  /** 模型提供方，如 "openai"、"ark" */
  provider: string;
  /** 模型名称与版本，如 "gpt-4o-mini / 2026-08" */
  modelName: string;
  /** 调用耗时（毫秒） */
  latencyMs: number;
  status: AiReviewStatus;
  /** 调用时间 */
  createdAt: string;
}

/** 审核决策记录（表 2-21 ModerationRecord），自动与人工结果都写这条序列 */
export interface ModerationRecord {
  id: number;
  targetType: ModerationTargetType;
  targetId: number;
  source: ModerationSource;
  result: Verdict;
  /** AI 决策时关联的模型调用结果 */
  aiReviewResultId?: number | null;
  /** 处置理由，面向用户展示与申诉说明（DB 长度 255） */
  reason: string;
  /** 人工审核时为管理员 ID，规则与 AI 来源为空 */
  reviewerId?: number | null;
  /** 人工复核时间，自动决策时为空 */
  reviewedAt?: string | null;
  createdAt: string;
}

/** 附件快照（复用 UserStory 里的多媒体产物） */
export interface ContentAttachment {
  id: number;
  /** IMAGE / VIDEO / AUDIO / FILE */
  kind: 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
  url: string;
  /** 视频封面 / 缩略图 */
  coverUrl?: string;
  /** 文件名或原始显示名 */
  name?: string;
  /** 时长（秒），视频/音频用 */
  duration?: number;
}

/** 被审核对象的内容快照 */
export interface ContentSnapshot {
  /** 作者信息 */
  authorId: number;
  authorName: string;
  authorAvatarUrl?: string;
  /** 归属社区与分区，社区管理员作用域收敛依赖这两个字段 */
  communityId: number;
  communityName: string;
  sectionId?: number | null;
  sectionName?: string | null;
  /** 标题（帖子有，评论没有） */
  title?: string | null;
  /** 正文（截断后的摘要与完整正文分别给列表和详情用） */
  excerpt: string;
  body?: string;
  attachments?: ContentAttachment[];
  /** 发布时间 */
  publishedAt: string;
  /** 当前用户可见状态：VISIBLE / HIDDEN / DELETED */
  visibleState?: 'VISIBLE' | 'HIDDEN' | 'DELETED';
}

/**
 * 审核队列 / 列表项
 * 架构文档 3.4.2 第 43 步明确：每条含"对象快照、正文与附件、命中规则、AI 风险等级、标签、建议与理由"。
 */
export interface ModerationItem {
  /** 队列项主键，等于 ModerationRecord.id */
  id: number;
  targetType: ModerationTargetType;
  targetId: number;
  snapshot: ContentSnapshot;
  /** 命中的规则编码或名称，规则判定时存在 */
  hitRules?: string[];
  /** AI 结果摘要（列表只需等级与标签，完整结果走详情接口） */
  riskLevel?: RiskLevel;
  aiLabels?: string[];
  aiRecommendation?: string;
  /** 当前审核状态（ModerationRecord.result） */
  status: Verdict;
  source: ModerationSource;
  createdAt: string;
  /** 是否已有 AI 结果，用于列表展示"AI 已审/降级" */
  aiStatus?: AiReviewStatus;
}

/** 列表查询参数（对应 GET /api/moderation） */
export interface ModerationQuery {
  /** 审核状态；待人工复核队列固定传 PENDING */
  status?: Verdict | 'ALL';
  targetType?: ModerationTargetType | 'ALL';
  communityId?: number | 'ALL';
  /** 时间范围，闭区间，ISO 日期字符串 yyyy-MM-dd */
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}

/** 分页返回结构 */
export interface PageResult<T> {
  list: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** 人工复核提交体（POST /api/moderation/{targetId}/review） */
export interface ReviewPayload {
  targetType: ModerationTargetType;
  /** 只允许 PASS / HIDE / DELETE，PENDING 为系统内部状态 */
  verdict: Exclude<Verdict, 'PENDING'>;
  /** 处置理由，必填；DB 上限 255 字符 */
  reason: string;
}

/** 详情返回：队列项 + AI 完整结果 + 历史处置记录 */
export interface ModerationDetail {
  item: ModerationItem;
  aiReview?: AiReviewResult | null;
  /** 该对象的全部审核记录（含自动决策），按时间倒序，人工不覆盖自动 */
  records: ModerationRecord[];
}
