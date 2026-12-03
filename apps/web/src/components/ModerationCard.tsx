/**
 * 队列卡片
 * -------------------------------------------------------------
 * 列表展示：内容类型 + 风险等级 + 审核状态 + AI 状态 + 摘要 + 归属/作者/时间。
 * 点击整卡进入详情复核，符合移动端点击区域大于 44px 的可用性要求。
 */

import { Text, View } from '@tarojs/components';
import type { ModerationItem } from '../types/moderation';
import { formatTime, truncate } from '../utils/format';
import { AiStatusTag, RiskTag, SourceTag, TypeTag, VerdictTag } from './Tags';

interface Props {
  item: ModerationItem;
  onClick: (item: ModerationItem) => void;
}

export default function ModerationCard({ item, onClick }: Props) {
  const { snapshot } = item;
  const attachmentCount = snapshot.attachments ? snapshot.attachments.length : 0;

  return (
    <View className="mo-card" onClick={() => onClick(item)}>
      <View className="mo-card-head">
        <View className="mo-card-left">
          <TypeTag type={item.targetType} />
          <RiskTag level={item.riskLevel} />
          <VerdictTag status={item.status} />
          <AiStatusTag status={item.aiStatus} />
        </View>
      </View>

      <View className="mo-excerpt">{truncate(snapshot.title || snapshot.excerpt, 72)}</View>

      <View className="mo-meta">
        <Text className="mo-meta-item">
          {snapshot.communityName}
          {snapshot.sectionName ? ` / ${snapshot.sectionName}` : ''}
        </Text>
        <Text className="mo-meta-item">作者：{snapshot.authorName}</Text>
        <Text className="mo-meta-item">{formatTime(item.createdAt)}</Text>
        {attachmentCount > 0 && <Text className="mo-meta-item">附件 {attachmentCount}</Text>}
        <SourceTag source={item.source} />
      </View>
    </View>
  );
}
