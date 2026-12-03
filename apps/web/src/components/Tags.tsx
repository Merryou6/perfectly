/**
 * 标签类小组件
 * -------------------------------------------------------------
 * 把枚举到"颜色 + 文案"的映射集中在这里，页面里只写 <RiskTag level={..} />，
 * 后续改配色只动这一处，符合"样式与逻辑分离"的代码规范。
 */

import { Text, View } from '@tarojs/components';
import type { AiReviewStatus, ModerationSource, ModerationTargetType, RiskLevel, Verdict } from '../types/moderation';
import {
  AI_STATUS_TEXT,
  RISK_TEXT,
  SOURCE_TEXT,
  TARGET_TYPE_TEXT,
  VERDICT_TEXT,
} from '../utils/format';

/** 风险等级标签：高=红、中=橙、低=绿 */
export function RiskTag({ level }: { level?: RiskLevel }) {
  if (!level) return null;
  const className =
    level === 'HIGH' ? 'mo-tag mo-tag-high' : level === 'MEDIUM' ? 'mo-tag mo-tag-medium' : 'mo-tag mo-tag-low';
  return <Text className={className}>{RISK_TEXT[level]}</Text>;
}

/** 审核状态标签 */
export function VerdictTag({ status }: { status: Verdict }) {
  const map: Record<Verdict, string> = {
    PENDING: 'mo-tag mo-tag-pending',
    PASS: 'mo-tag mo-tag-pass',
    HIDE: 'mo-tag mo-tag-hide',
    DELETE: 'mo-tag mo-tag-delete',
  };
  return <Text className={map[status]}>{VERDICT_TEXT[status]}</Text>;
}

/** 内容类型标签（帖子 / 评论 / 评论附件 / 频道消息 / 文件 / 用户） */
export function TypeTag({ type }: { type: ModerationTargetType }) {
  return <Text className="mo-tag">{TARGET_TYPE_TEXT[type] || type}</Text>;
}

/** 审核来源标签（人工 / 规则 / AI） */
export function SourceTag({ source }: { source: ModerationSource }) {
  return <Text className="mo-tag">{SOURCE_TEXT[source] || source}</Text>;
}

/** AI 调用状态：超时、降级这类要显式提示，避免管理员误判为模型结论 */
export function AiStatusTag({ status }: { status?: AiReviewStatus }) {
  if (!status) return null;
  if (status === 'SUCCESS') return <Text className="mo-tag mo-tag-pass">{AI_STATUS_TEXT[status]}</Text>;
  return (
    <Text className={status === 'TIMEOUT' || status === 'ERROR' ? 'mo-tag mo-tag-high' : 'mo-tag mo-tag-medium'}>
      AI {AI_STATUS_TEXT[status] || status}
    </Text>
  );
}

/** 模型返回的内容标签数组 */
export function LabelChips({ labels }: { labels?: string[] }) {
  if (!labels || labels.length === 0) return <Text className="mo-tag">无标签</Text>;
  return (
    <View className="mo-labels">
      {labels.map((label) => (
        <Text key={label} className="mo-label-chip">
          {label}
        </Text>
      ))}
    </View>
  );
}
