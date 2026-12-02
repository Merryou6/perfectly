/**
 * 分页条
 * -------------------------------------------------------------
 * 移动端只给"上一页 / 下一页 + 共 N 条"，不做页码跳转，减少误触。
 */

import { Button, Text, View } from '@tarojs/components';

interface Props {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
  loading?: boolean;
}

export default function Pagination({ page, pageSize, total, onChange, loading }: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <View className="mo-pager">
      <Button
        className="mo-btn"
        disabled={page <= 1 || loading}
        onClick={() => onChange(page - 1)}
      >
        上一页
      </Button>
      <Text>
        第 {page} / {totalPages} 页 · 共 {total} 条
      </Text>
      <Button
        className="mo-btn"
        disabled={page >= totalPages || loading}
        onClick={() => onChange(page + 1)}
      >
        下一页
      </Button>
    </View>
  );
}
