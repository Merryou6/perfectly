/**
 * 展示层文案与格式化
 * -------------------------------------------------------------
 * 把枚举值统一转成中文，避免各页面各写一套，答辩时也好解释"口径统一"。
 */

import type {
  AiReviewStatus,
  ModerationSource,
  ModerationTargetType,
  RiskLevel,
  Verdict,
} from '../types/moderation';

/** 内容类型中文名 */
export const TARGET_TYPE_TEXT: Record<ModerationTargetType, string> = {
  POST: '帖子',
  COMMENT: '评论',
  COMMENT_ATTACHMENT: '评论附件',
  CHANNEL_MESSAGE: '频道消息',
  FILE: '云盘文件',
  USER: '用户',
};

/** 审核状态中文名 */
export const VERDICT_TEXT: Record<Verdict, string> = {
  PASS: '已通过',
  HIDE: '已隐藏',
  DELETE: '已删除',
  PENDING: '待人工复核',
};

/** 审核来源中文名 */
export const SOURCE_TEXT: Record<ModerationSource, string> = {
  MANUAL: '人工',
  RULE: '规则',
  AI: 'AI',
};

/** 风险等级中文名 */
export const RISK_TEXT: Record<RiskLevel, string> = {
  HIGH: '高风险',
  MEDIUM: '中风险',
  LOW: '低风险',
};

/** AI 调用状态中文名 */
export const AI_STATUS_TEXT: Record<AiReviewStatus, string> = {
  SUCCESS: '正常',
  TIMEOUT: '调用超时',
  ERROR: '调用失败',
  INVALID_OUTPUT: '输出不合法',
  FALLBACK: '已降级',
};

/** AI 建议中文名；后端可能返回 PASS / REVIEW / DELETE / HIDE */
export function recommendationText(value?: string): string {
  if (!value) return '—';
  const map: Record<string, string> = {
    PASS: '建议通过',
    REVIEW: '建议人工复核',
    DELETE: '建议删除',
    HIDE: '建议隐藏',
  };
  return map[value] || value;
}

/** ISO 时间 → 2026-11-29 20:12 */
export function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** 只取日期部分，用于筛选参数 */
export function formatDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** 今天往前推 n 天，给默认时间范围用 */
export function dateOffset(days: number): string {
  const now = new Date();
  now.setDate(now.getDate() + days);
  return formatDate(now);
}

/** 文本截断，列表摘要用 */
export function truncate(text?: string, max = 60): string {
  if (!text) return '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 风险等级 → 颜色（与 styles/moderation.css 对应） */
export function riskColor(level?: RiskLevel): string {
  if (level === 'HIGH') return '#d4380d';
  if (level === 'MEDIUM') return '#d48806';
  if (level === 'LOW') return '#389e0d';
  return '#8c8c8c';
}

/** 审核状态 → 颜色 */
export function verdictColor(verdict: Verdict): string {
  if (verdict === 'PENDING') return '#0958d9';
  if (verdict === 'PASS') return '#389e0d';
  if (verdict === 'HIDE') return '#d48806';
  return '#cf1322';
}
