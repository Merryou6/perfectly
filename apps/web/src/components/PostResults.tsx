import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import type { PageResult, Post } from "@perfectly/contracts";
import { hasNextPage, mergePages } from "@/utils/pagination";
import { PageState } from "./PageState";
import { PostCard } from "./PostCard";
import "./PostResults.css";

export function PostResults({ label, empty, readPage, onOpen, renderStatus, excludedPostId }: {
  label: string;
  empty: string;
  readPage: (page: number, pageSize: number) => Promise<PageResult<Post>>;
  onOpen: (post: Post) => void;
  renderStatus?: (post: Post) => ReactNode;
  excludedPostId?: number;
}) {
  const [result, setResult] = useState<PageResult<Post> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(true);
  const requestVersion = useRef(0);
  const inFlight = useRef(false);

  const load = async (page: number) => {
    const version = ++requestVersion.current;
    inFlight.current = true;
    setLoading(true);
    setError("");
    if (page === 1) setResult(null);
    try {
      const next = await readPage(page, 20);
      if (version !== requestVersion.current) return;
      setResult((current) => ({ ...next, items: mergePages(page > 1 ? current?.items ?? [] : [], next.items) }));
    } catch (err) {
      if (version === requestVersion.current) setError(err instanceof Error ? err.message : "帖子加载失败");
    } finally {
      if (version === requestVersion.current) {
        inFlight.current = false;
        setLoading(false);
      }
    }
  };

  useDidShow(() => setVisible(true));
  useDidHide(() => {
    requestVersion.current += 1;
    setVisible(false);
  });
  useEffect(() => {
    if (visible) void load(1);
    return () => { requestVersion.current += 1; };
  }, [readPage, visible]);

  const loadMore = () => {
    if (result && !inFlight.current) void load(result.page + 1);
  };
  const items = result?.items.filter((post) => post.id !== excludedPostId) ?? [];

  return (
    <section className="post-results" aria-label={label} aria-busy={loading}>
      {!result ? (
        loading ? <PageState kind="loading" message="正在加载帖子" />
          : <PageState kind="error" title="帖子加载失败" message={error} retry={() => void load(1)} />
      ) : result.items.length ? (
        <>
          <p className="post-results__count">共 {result.total} 篇帖子</p>
          <ul className="post-results__list">
            {items.map((post) => (
              <li key={post.id}>
                {renderStatus?.(post)}
                <PostCard post={post} onOpen={onOpen} active={visible} />
              </li>
            ))}
          </ul>
          {loading ? <p role="status">正在加载更多帖子</p>
            : error ? <PageState kind="error" title="无法加载下一页" message={error} retry={loadMore} />
            : hasNextPage(result) ? <button type="button" className="secondary-button" onClick={loadMore}>加载更多</button>
            : null}
        </>
      ) : <PageState kind="empty" title={empty} />}
    </section>
  );
}
