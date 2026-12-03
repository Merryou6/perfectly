/**
 * 筛选栏
 * -------------------------------------------------------------
 * 覆盖 ID1000263 要求的四个查询维度：社区、内容类型、审核状态、时间范围。
 * 交互策略：
 * - 状态/类型/社区：改动立即触发查询（体验更顺）
 * - 时间范围：选完起止日期后点"查询"，避免每点一次都请求
 * 注意：这里只产出查询条件，真正的过滤由后端按作用域执行。
 */

import { Text, View, Picker, Button } from '@tarojs/components';
import type { ModerationTargetType, Verdict } from '../types/moderation';
import { TARGET_TYPE_TEXT, VERDICT_TEXT } from '../utils/format';

export interface FilterValue {
  status: Verdict | 'ALL';
  targetType: ModerationTargetType | 'ALL';
  communityId: number | 'ALL';
  from: string;
  to: string;
}

interface Props {
  value: FilterValue;
  communities: Array<{ id: number; name: string }>;
  /** 是否平台管理员；社区管理员不显示社区选择器（作用域已由后端收敛） */
  showCommunityPicker: boolean;
  onChange: (patch: Partial<FilterValue>, immediate?: boolean) => void;
}

const STATUS_OPTIONS: Array<{ key: Verdict | 'ALL'; label: string }> = [
  { key: 'PENDING', label: '待人工复核' },
  { key: 'PASS', label: '已通过' },
  { key: 'HIDE', label: '已隐藏' },
  { key: 'DELETE', label: '已删除' },
  { key: 'ALL', label: '全部' },
];

const TYPE_OPTIONS: Array<ModerationTargetType | 'ALL'> = [
  'ALL',
  'POST',
  'COMMENT',
  'COMMENT_ATTACHMENT',
  'CHANNEL_MESSAGE',
  'FILE',
  'USER',
];

export default function FilterBar({ value, communities, showCommunityPicker, onChange }: Props) {
  // 内容类型下拉的文案与下标
  const typeLabels = TYPE_OPTIONS.map((one) => (one === 'ALL' ? '全部类型' : TARGET_TYPE_TEXT[one]));
  const typeIndex = Math.max(0, TYPE_OPTIONS.indexOf(value.targetType));

  const communityLabels = ['全部社区', ...communities.map((one) => one.name)];
  const communityIds: Array<number | 'ALL'> = ['ALL', ...communities.map((one) => one.id)];
  const communityIndex = Math.max(0, communityIds.indexOf(value.communityId));

  return (
    <View className="mo-filter">
      {/* 一行状态分段：待复核是默认视图 */}
      <View className="mo-seg" style={{ marginBottom: '10px' }}>
        {STATUS_OPTIONS.map((one) => (
          <Text
            key={one.key}
            className={`mo-seg-item ${value.status === one.key ? 'active' : ''}`}
            onClick={() => onChange({ status: one.key }, true)}
          >
            {one.label}
          </Text>
        ))}
      </View>

      <View className="mo-filter-row">
        {/* 内容类型 */}
        <View className="mo-field">
          <Text className="mo-field-label">类型</Text>
          <Picker
            mode="selector"
            range={typeLabels}
            value={typeIndex}
            onChange={(e: any) => {
              const index = Number(e.detail.value);
              onChange({ targetType: TYPE_OPTIONS[index] }, true);
            }}
          >
            <View className="mo-select">{typeLabels[typeIndex]}</View>
          </Picker>
        </View>

        {/* 社区：仅平台管理员可选，社区管理员只看自己的社区 */}
        {showCommunityPicker && (
          <View className="mo-field">
            <Text className="mo-field-label">社区</Text>
            <Picker
              mode="selector"
              range={communityLabels}
              value={communityIndex}
              onChange={(e: any) => {
                const index = Number(e.detail.value);
                onChange({ communityId: communityIds[index] }, true);
              }}
            >
              <View className="mo-select">{communityLabels[communityIndex]}</View>
            </Picker>
          </View>
        )}

        {/* 时间范围：起始 */}
        <View className="mo-field">
          <Text className="mo-field-label">起</Text>
          <Picker
            mode="date"
            value={value.from || '2026-11-01'}
            onChange={(e: any) => onChange({ from: String(e.detail.value) })}
          >
            <View className="mo-select">{value.from || '不限'}</View>
          </Picker>
        </View>

        {/* 时间范围：截止 */}
        <View className="mo-field">
          <Text className="mo-field-label">止</Text>
          <Picker
            mode="date"
            value={value.to || '2026-11-30'}
            onChange={(e: any) => onChange({ to: String(e.detail.value) })}
          >
            <View className="mo-select">{value.to || '不限'}</View>
          </Picker>
        </View>

        <Button className="mo-btn mo-btn-primary" onClick={() => onChange({}, true)}>
          查询
        </Button>
        {(value.from || value.to) && (
          <Button className="mo-btn mo-btn-ghost" onClick={() => onChange({ from: '', to: '' }, true)}>
            清除时间
          </Button>
        )}
      </View>
    </View>
  );
}
