/**
 * 复核弹层
 * -------------------------------------------------------------
 * 对应 ID1000263 验收标准第 3 条："管理员可以通过或驳回内容，并留下处理意见"。
 * 规则：
 * 1. 处置结论三选一：通过(PASS) / 驳回-隐藏(HIDE) / 删除(DELETE)；
 * 2. 除"通过"外，理由必填，最少 5 字、最多 255 字（与 ModerationRecord.reason 字段长度一致）；
 * 3. 社区管理员跨社区处置时直接禁用提交，并给出原因文案（后端仍会二次校验）。
 */

import { useState } from 'react';
import { Button, Text, Textarea, View } from '@tarojs/components';
import type { ReviewPayload } from '../types/moderation';

export type VerdictChoice = ReviewPayload['verdict'];

interface Props {
  visible: boolean;
  communityName: string;
  /** 当前用户是否被允许处置该社区内容 */
  canReview: boolean;
  submitting: boolean;
  /** 打开弹层时预选的结论，默认"驳回（隐藏）" */
  defaultVerdict?: VerdictChoice;
  onCancel: () => void;
  onSubmit: (verdict: VerdictChoice, reason: string) => void;
}

const REASON_MAX = 255;
const REASON_MIN = 5;

const OPTIONS: Array<{ key: VerdictChoice; label: string; desc: string }> = [
  { key: 'PASS', label: '通过', desc: '内容保持可见' },
  { key: 'HIDE', label: '驳回（隐藏）', desc: '用户端不可见，可恢复' },
  { key: 'DELETE', label: '删除', desc: '标记删除，不可见' },
];

export default function ReviewDialog({
  visible,
  communityName,
  canReview,
  submitting,
  defaultVerdict = 'HIDE',
  onCancel,
  onSubmit,
}: Props) {
  const [verdict, setVerdict] = useState<VerdictChoice>(defaultVerdict);
  const [reason, setReason] = useState('');

  if (!visible) return null;

  const trimmed = reason.trim();
  // 通过可以不写理由；隐藏和删除必须有理由，便于用户申诉时说明
  const reasonInvalid = verdict !== 'PASS' && trimmed.length < REASON_MIN;
  const tooLong = trimmed.length > REASON_MAX;
  const canSubmit = canReview && !submitting && !reasonInvalid && !tooLong;

  return (
    <View className="mo-mask" onClick={onCancel}>
      {/* 阻止冒泡：点弹层内部不关闭 */}
      <View className="mo-dialog" onClick={(e: any) => e.stopPropagation()}>
        <View className="mo-dialog-title">人工复核处置</View>
        <View className="mo-dialog-sub">
          处置对象所属社区：{communityName}
          {!canReview ? '（当前账号无权处置该社区内容）' : ''}
        </View>

        {OPTIONS.map((one) => (
          <View
            key={one.key}
            className={`mo-option ${verdict === one.key ? 'active' : ''}`}
            onClick={() => setVerdict(one.key)}
          >
            <View className="mo-option-dot" />
            <Text>{one.label}</Text>
            <Text className="mo-option-desc">{one.desc}</Text>
          </View>
        ))}

        <Textarea
          className="mo-textarea"
          placeholder={verdict === 'PASS' ? '（可选）补充说明' : '请填写处置理由，会展示给作者用于申诉'}
          value={reason}
          maxlength={REASON_MAX}
          onInput={(e: any) => setReason(e.detail.value)}
        />

        <View className={`mo-counter ${tooLong ? 'mo-counter-error' : ''}`}>
          {trimmed.length}/{REASON_MAX}
          {reasonInvalid ? ` · 至少 ${REASON_MIN} 字` : ''}
        </View>

        <View className="mo-actions">
          <Button className="mo-btn" onClick={onCancel} disabled={submitting}>
            取消
          </Button>
          <Button className="mo-btn mo-btn-primary" disabled={!canSubmit} onClick={() => onSubmit(verdict, trimmed)}>
            {submitting ? '提交中…' : '确认处置'}
          </Button>
        </View>
      </View>
    </View>
  );
}
