/**
 * 页面：审核详情 / 人工复核
 * 路由：pages/admin/moderation/detail?targetId=xxx&targetType=POST
 * 对应需求：ID1000263（展示风险等级、标签、建议、理由、模型信息与降级状态，并处置）
 *
 * 页面分四块：
 * 1. 内容快照：社区/分区、作者、发布时间、正文、附件（图片可点开、视频可播放）
 * 2. AI 审核结果：风险等级、标签、建议、判断理由、模型提供方与版本、耗时、调用状态
 *    —— 调用状态（超时/降级）必须显式展示，否则管理员会把降级规则当成模型结论
 * 3. 处置记录时间线：自动决策与人工记录都保留，人工不覆盖自动（架构文档 3.4.2 第 46 步）
 * 4. 底部处置条：通过 / 驳回 / 删除，均走同一个复核接口
 */

import { useEffect, useState } from 'react';
import Taro, { useRouter } from '@tarojs/taro';
import { Button, Text, View } from '@tarojs/components';
import { ENV } from '../../../config/env';
import MediaAttachments from '../../../components/MediaAttachments';
import ReviewDialog, { VerdictChoice } from '../../../components/ReviewDialog';
import { AiStatusTag, LabelChips, RiskTag, SourceTag, TypeTag, VerdictTag } from '../../../components/Tags';
import {
  cacheLastItem,
  getModerationDetail,
  markNeedRefresh,
  reviewTarget,
  USE_MOCK,
} from '../../../services/moderation';
import type { ModerationDetail, ModerationRecord, ModerationTargetType } from '../../../types/moderation';
import { formatTime, recommendationText, VERDICT_TEXT } from '../../../utils/format';
import { canAccessModeration, canReviewCommunity, getAuthUser } from '../../../utils/permission';
import '../../../styles/moderation.css';

export default function ModerationDetailPage() {
  const router = useRouter();
  const targetId = Number(router.params.targetId);
  const targetType = (router.params.targetType || 'POST') as ModerationTargetType;

  const [detail, setDetail] = useState<ModerationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState('');
  const [dialogVisible, setDialogVisible] = useState(false);
  const [dialogVerdict, setDialogVerdict] = useState<VerdictChoice>('HIDE');
  const [submitting, setSubmitting] = useState(false);
  const [denied, setDenied] = useState(false);

  /** 拉详情：失败时给出明确文案，而不是白屏 */
  const loadDetail = async () => {
    setLoading(true);
    setErrorText('');
    try {
      const result = await getModerationDetail(targetId, targetType);
      setDetail(result);
      if (result?.item) cacheLastItem(result.item);
    } catch (error: any) {
      setErrorText(error?.message || '详情加载失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const user = getAuthUser();
    if (!canAccessModeration(user)) {
      setDenied(true);
      setLoading(false);
      return;
    }
    loadDetail();
  }, []);

  if (denied) {
    return (
      <View className="mo-page">
        <View className="mo-empty">当前账号无权访问审核页面。</View>
      </View>
    );
  }

  if (loading) {
    return (
      <View className="mo-page">
        <View className="mo-loading">加载中…</View>
      </View>
    );
  }

  if (errorText || !detail) {
    return (
      <View className="mo-page">
        <View className="mo-empty">{errorText || '未找到该审核对象'}</View>
        <View style={{ textAlign: 'center', marginTop: '12px' }}>
          <Button className="mo-btn" onClick={loadDetail}>
            重新加载
          </Button>
        </View>
      </View>
    );
  }

  const { item, aiReview, records } = detail;
  const { snapshot } = item;
  const user = getAuthUser();
  // 社区管理员跨社区时禁用处置入口（后端仍会二次校验作用域）
  const canReview = canReviewCommunity(user, snapshot.communityId);

  /** 打开弹层并预选结论 */
  const openDialog = (verdict: VerdictChoice) => {
    setDialogVerdict(verdict);
    setDialogVisible(true);
  };

  /** 提交复核 */
  const handleSubmit = async (verdict: VerdictChoice, reason: string) => {
    setSubmitting(true);
    try {
      await reviewTarget(targetId, { targetType, verdict, reason });
      // 本地追加一条人工记录，保证返回列表前页面已是正确状态
      const localRecord: ModerationRecord = {
        id: -Date.now(),
        targetType,
        targetId,
        source: 'MANUAL',
        result: verdict,
        reason,
        reviewerId: user?.id || null,
        reviewedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      setDetail({
        ...detail,
        item: {
          ...item,
          status: verdict,
          // 同步可见状态，避免处置后「状态已隐藏、可见状态仍写正常可见」自相矛盾
          snapshot: {
            ...snapshot,
            visibleState: verdict === 'HIDE' ? 'HIDDEN' : verdict === 'DELETE' ? 'DELETED' : 'VISIBLE',
          },
        },
        records: [localRecord, ...(records || [])],
      });
      setDialogVisible(false);
      // 通知列表页刷新
      markNeedRefresh();
      Taro.showToast({ title: `处置成功：${VERDICT_TEXT[verdict]}`, icon: 'success' });
      setTimeout(() => Taro.navigateBack({ delta: 1 }), ENV.BACK_DELAY);
    } catch (error: any) {
      Taro.showToast({ title: error?.message || '提交失败，请重试', icon: 'none' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View className="mo-page">
      <View className="mo-header">
        <View>
          <View className="mo-title">复核详情</View>
          <View className="mo-subtitle">
            {`${item.targetType} #${item.targetId} · ${formatTime(item.createdAt)}`}
          </View>
        </View>
        <VerdictTag status={item.status} />
      </View>

      {/* 1. 内容快照 */}
      <View className="mo-section">
        <View className="mo-section-title">内容快照</View>
        <View className="mo-card-left" style={{ marginBottom: '8px' }}>
          <TypeTag type={item.targetType} />
          <RiskTag level={aiReview?.riskLevel || item.riskLevel} />
          {item.hitRules && item.hitRules.length > 0 && (
            <Text className="mo-tag">命中规则 {item.hitRules.join('、')}</Text>
          )}
        </View>

        <View className="mo-kv">
          <Text className="mo-kv-key">所属社区</Text>
          <Text className="mo-kv-value">
            {snapshot.communityName}
            {snapshot.sectionName ? ` / ${snapshot.sectionName}` : ''}
          </Text>
        </View>
        <View className="mo-kv">
          <Text className="mo-kv-key">作者</Text>
          <Text className="mo-kv-value">
            {snapshot.authorName}（ID {snapshot.authorId}）
          </Text>
        </View>
        <View className="mo-kv">
          <Text className="mo-kv-key">发布时间</Text>
          <Text className="mo-kv-value">{formatTime(snapshot.publishedAt)}</Text>
        </View>
        <View className="mo-kv">
          <Text className="mo-kv-key">可见状态</Text>
          <Text className="mo-kv-value">
            {snapshot.visibleState === 'HIDDEN'
              ? '已隐藏'
              : snapshot.visibleState === 'DELETED'
              ? '已删除'
              : '正常可见'}
          </Text>
        </View>

        {snapshot.title && (
          <View className="mo-kv">
            <Text className="mo-kv-key">标题</Text>
            <Text className="mo-kv-value">{snapshot.title}</Text>
          </View>
        )}

        <View className="mo-body">{snapshot.body || snapshot.excerpt}</View>
        <MediaAttachments attachments={snapshot.attachments} />
      </View>

      {/* 2. AI 审核结果 */}
      <View className="mo-section">
        <View className="mo-section-title">AI 审核结果</View>
        {aiReview ? (
          <View className="mo-ai-box">
            <View className="mo-card-left">
              <RiskTag level={aiReview.riskLevel} />
              <AiStatusTag status={aiReview.status} />
              <Text className="mo-tag">{recommendationText(aiReview.recommendation)}</Text>
              <SourceTag source={item.source} />
            </View>

            <View>
              <View style={{ fontSize: '12px', color: '#8c8c8c', marginBottom: '6px' }}>内容标签</View>
              <LabelChips labels={aiReview.labels} />
            </View>

            <View>
              <View style={{ fontSize: '12px', color: '#8c8c8c', marginBottom: '6px' }}>判断理由</View>
              <View className="mo-rationale">{aiReview.rationale || '模型未返回理由'}</View>
            </View>

            <View className="mo-kv">
              <Text className="mo-kv-key">模型信息</Text>
              <Text className="mo-kv-value">
                {aiReview.provider} / {aiReview.modelName} · 耗时 {aiReview.latencyMs} ms
              </Text>
            </View>
            <View className="mo-kv">
              <Text className="mo-kv-key">调用时间</Text>
              <Text className="mo-kv-value">{formatTime(aiReview.createdAt)}</Text>
            </View>

            {aiReview.status !== 'SUCCESS' && (
              <View className="mo-rationale" style={{ color: '#cf1322' }}>
                该结论不是模型正常输出（{aiReview.status}），可能是规则降级结果，请人工重点核实。
              </View>
            )}
          </View>
        ) : (
          <View className="mo-empty" style={{ padding: '20px 0' }}>
            该内容没有 AI 审核结果（由规则或人工直接判定）
          </View>
        )}
      </View>

      {/* 3. 处置记录：自动 + 人工都保留 */}
      <View className="mo-section">
        <View className="mo-section-title">处置记录</View>
        {records && records.length > 0 ? (
          <View className="mo-timeline">
            {records.map((record) => (
              <View key={record.id} className={`mo-record ${record.source === 'MANUAL' ? 'manual' : ''}`}>
                <View className="mo-record-head">
                  <Text className="mo-tag">{record.source === 'MANUAL' ? '人工' : record.source === 'AI' ? 'AI' : '规则'}</Text>
                  <VerdictTag status={record.result} />
                  <Text style={{ color: '#8c8c8c', fontSize: '11px' }}>{formatTime(record.createdAt)}</Text>
                </View>
                <View className="mo-record-reason">{record.reason || '无理由记录'}</View>
              </View>
            ))}
          </View>
        ) : (
          <View className="mo-empty" style={{ padding: '20px 0' }}>
            暂无处置记录
          </View>
        )}
      </View>

      {/* 4. 处置条：吸附在底部，权限提示与 Mock 说明一起固定，避免被内容挤到视野外 */}
      <View className="mo-actions-band">
        {!canReview && (
          <View className="mo-warn-tip">
            该内容不属于你管理的社区，后端会拒绝本次处置；如需处理请联系平台管理员。
          </View>
        )}
        {USE_MOCK && (
          <View className="mo-mock-note">当前为 Mock 数据模式，提交只更新本地状态</View>
        )}
        <View className="mo-actions">
          <Button className="mo-btn mo-btn-ghost" disabled={!canReview} onClick={() => openDialog('PASS')}>
            通过
          </Button>
          <Button className="mo-btn mo-btn-warn" disabled={!canReview} onClick={() => openDialog('HIDE')}>
            驳回
          </Button>
          <Button className="mo-btn mo-btn-danger" disabled={!canReview} onClick={() => openDialog('DELETE')}>
            删除
          </Button>
        </View>
      </View>

      {/* 弹层：key 保证每次打开时状态重置为该结论 */}
      <ReviewDialog
        key={`${dialogVerdict}-${dialogVisible}`}
        visible={dialogVisible}
        communityName={snapshot.communityName}
        canReview={canReview}
        submitting={submitting}
        defaultVerdict={dialogVerdict}
        onCancel={() => setDialogVisible(false)}
        onSubmit={handleSubmit}
      />
    </View>
  );
}
