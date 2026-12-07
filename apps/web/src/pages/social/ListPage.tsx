import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import type { PageResult } from "@perfectly/contracts";
import { PageState } from "@/components/PageState";
import { hasNextPage, mergePages } from "@/utils/pagination";

export function useSocialList<T extends { id: number }>(read: (page: number, signal: AbortSignal) => Promise<PageResult<T>>) {
  const [items, setItems] = useState<T[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; next: number }>();
  const request = useRef<AbortController | null>(null);
  const wasHidden = useRef(false);

  const load = async (next: number) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(undefined);
    try {
      const result = await read(next, controller.signal);
      if (controller.signal.aborted) return;
      setItems((previous) => next === 1 ? result.items : mergePages(previous, result.items));
      setPage(result.page);
      setMore(hasNextPage(result));
    } catch (err) {
      if (!controller.signal.aborted) setError({ message: err instanceof Error ? err.message : "列表暂时无法读取", next });
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };
  useEffect(() => {
    void load(1);
    return () => request.current?.abort();
  }, []);
  useDidHide(() => { wasHidden.current = true; });
  useDidShow(() => {
    if (wasHidden.current) {
      wasHidden.current = false;
      void load(1);
    }
  });

  return { items, setItems, refresh: () => load(1), page, more, loading, error, load };
}

export function ListPage<T extends { id: number }>({ list, empty, label, children, busy }: {
  list: ReturnType<typeof useSocialList<T>>;
  empty: string;
  label: string;
  children: (item: T) => ReactNode;
  busy: boolean;
}) {
  if (!list.page && list.loading) return <PageState kind="loading" message="正在读取列表" />;
  if (!list.page && list.error) return <PageState kind="error" title="列表暂时没有加载出来"
    message={list.error.message} retry={() => void list.load(list.error!.next)} />;
  return (
    <>
      {list.items.length ? (
        <ul className="social-list" aria-label={label}>
          {list.items.map((item) => <li key={item.id}>{children(item)}</li>)}
        </ul>
      ) : <PageState kind="empty" title={empty} />}
      {list.error ? <div className="social-actions">
        <p className="form-error" role="alert">{list.error.message}</p>
        <button type="button" className="secondary-button" onClick={() => void list.load(list.error!.next)}>重试</button>
      </div> : null}
      {list.loading ? <p role="status">正在读取列表</p> : list.more && !list.error ? (
        <button type="button" className="secondary-button" disabled={busy} onClick={() => void list.load(list.page + 1)}>加载更多</button>
      ) : null}
    </>
  );
}
