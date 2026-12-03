/**
 * 页面：内容审核与人工复核（审核队列列表）
 * 路由：pages/admin/moderation/index
 * 对应需求：ID1000263 人工审核和处置社区内容（TAPD「内容审核与人工复核」）
 *
 * 页面职责：
 * 1. 进入即做角色守卫（普通用户不可访问）；
 * 2. 按 社区 / 内容类型 / 审核状态 / 时间范围 查询待复核队列；
 * 3. 点击卡片进入详情复核；
 * 4. 复核返回后自动刷新（useDidShow + 本地刷新标记）。
 */

import { useEffect, useState } from 'react';
import Taro, { useDidShow } from '@tarojs/taro';
import { Text, View } from '@tarojs/components';
import FilterBar, { FilterValue } from '../../../components/FilterBar';
import ModerationCard from '../../../components/ModerationCard';
import Pagination from '../../../components/Pagination';
import { cacheLastItem, consumeRefreshFlag, listCommunities, listModeration } from '../../../services/moderation';
import type { ModerationItem } from '../../../types/moderation';
import { ENV } from '../../../config/env';
import { canAccessModeration, getAuthUser, isPlatformAdmin } from '../../../utils/permission';
import '../../../styles/moderation.css';

const PAGE_SIZE = ENV.PAGE_SIZE;

/** 标题副文案：跟随当前筛选状态变化，避免切到「已通过」后标题还写着「待人工复核」 */
const STATUS_LABEL: Record<string, string> = {
  PENDING: '待人工复核队列',
  PASS: '已通过内容',
  HIDE: '已隐藏内容',
  DELETE: '已删除内容',
  ALL: '全部处置记录',
};

const DEFAULT_FILTER: FilterValue = {
  status: 'PENDING',
  targetType: 'ALL',
  communityId: 'ALL',
  from: '',
  to: '',
};

export default function ModerationListPage() {
  const [filter, setFilter] = useState<FilterValue>(DEFAULT_FILTER);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ModerationItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [communities, setCommunities] = useState<Array<{ id: number; name: string }>>([]);
  const [roleText, setRoleText] = useState('');
  const [denied, setDenied] = useState(false);

  /** 拉取列表；query 用最新 filter 与页码，避免闭包拿到旧值 */
  const fetchList = async (nextFilter: FilterValue, nextPage: number) => {
    setLoading(true);
    try {
      const result = await listModeration({
        status: nextFilter.status,
        targetType: nextFilter.targetType,
        communityId: nextFilter.communityId,
        from: nextFilter.from,
        to: nextFilter.to,
        page: nextPage,
        pageSize: PAGE_SIZE,
      });
      setList(result.list || []);
      setTotal(result.total || 0);
    } catch (error: any) {
      setList([]);
      setTotal(0);
      Taro.showToast({ title: error?.message || '加载失败', icon: 'none' });
    } finally {
      setLoading(false);
    }
  };

  // 首屏：权限校验 + 社区列表 + 队列
  useEffect(() => {
    const user = getAuthUser();
    if (!canAccessModeration(user)) {
      setDenied(true);
      Taro.showToast({ title: '无权访问审核页面', icon: 'none' });
      return;
    }
    setRoleText(isPlatformAdmin(user) ? '平台管理员 · 全平台' : '社区管理员 · 仅本社区');
    listCommunities().then(setCommunities);
    fetchList(DEFAULT_FILTER, 1);
  }, []);

  // 从详情页复核完返回时刷新，保证列表状态与后端一致
  useDidShow(() => {
    if (denied) return;
    if (consumeRefreshFlag()) {
      fetchList(filter, page);
    }
  });

  /** 筛选变化：立即查询时把页码重置为 1 */
  const handleFilterChange = (patch: Partial<FilterValue>, immediate?: boolean) => {
    const nextFilter = { ...filter, ...patch };
    setFilter(nextFilter);
    if (immediate) {
      setPage(1);
      fetchList(nextFilter, 1);
    }
  };

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    fetchList(filter, nextPage);
  };

  const handleCardClick = (item: ModerationItem) => {
    // 先缓存快照，详情接口不可用时也能渲染，避免白屏
    cacheLastItem(item);
    Taro.navigateTo({
      url: `${ENV.MODERATION_DETAIL_PAGE}?targetId=${item.targetId}&targetType=${item.targetType}`,
    });
  };

  if (denied) {
    return (
      <View className="mo-page">
        <View className="mo-empty">当前账号无权访问审核页面，请联系平台管理员开通权限。</View>
      </View>
    );
  }

  return (
    <View className="mo-page">
      <View className="mo-header">
        <View>
          <View className="mo-title">内容审核与人工复核</View>
          <View className="mo-subtitle">{`${STATUS_LABEL[filter.status] || '审核队列'} · 共 ${total} 条`}</View>
        </View>
        <Text className="mo-role-badge">{roleText}</Text>
      </View>

      <FilterBar
        value={filter}
        communities={communities}
        showCommunityPicker={isPlatformAdmin(getAuthUser())}
        onChange={handleFilterChange}
      />

      {loading ? (
        <View className="mo-loading">加载中…</View>
      ) : list.length === 0 ? (
        <View className="mo-empty">
          当前条件下没有待处理内容
          <View style={{ fontSize: '12px', marginTop: '6px', color: '#bfbfbf' }}>
            可切换上方状态为「全部」查看已处置记录
          </View>
        </View>
      ) : (
        <View className="mo-list">
          {list.map((item) => (
            <ModerationCard key={`${item.targetType}-${item.targetId}`} item={item} onClick={handleCardClick} />
          ))}
        </View>
      )}

      {list.length > 0 && (
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={handlePageChange} loading={loading} />
      )}
    </View>
  );
}
