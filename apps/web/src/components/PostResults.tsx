import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import type { PageResult, Post } from "@perfectly/contracts";
import { hasNextPage, mergePages } from "@/utils/pagination";
import { useAuthStore } from "@/store/auth";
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
  const token = useAuthStore((state) => state.token);
  const region = useRef<HTMLElement>(null);
  const resume = useRef<{ read: typeof readPage; token: string; page: number; top: number }>();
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
      if (version !== requestVersion.current || token !== useAuthStore.getState().token) return;
      const saved = resume.current;
      const pages = [next];
      if (page === 1 && saved?.read === readPage && saved.token === token) {
        // A returned list may have changed while the reader was away. Never show stale posts.
        const end = Math.min(saved.page, Math.ceil(next.total / next.pageSize));
        for (let index = 2; index <= end; index++) {
          pages.push(await readPage(index, 20));
          if (version !== requestVersion.current || token !== useAuthStore.getState().token) return;
        }
      }
      const last = pages[pages.length - 1];
      setResult((current) => ({ ...last, items: mergePages(page > 1 ? current?.items ?? [] : [], pages.flatMap((p) => p.items)) }));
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
    if (result) resume.current = {
      read: readPage, token, page: result.page, top: region.current?.closest(".taro_page")?.scrollTop ?? 0,
    };
    setResult(null);
    setLoading(true);
    setVisible(false);
  });
  useLayoutEffect(() => {
    const saved = resume.current;
    if (saved && (saved.read !== readPage || saved.token !== token)) resume.current = undefined;
    if (visible) void load(1);
    return () => { requestVersion.current += 1; };
  }, [readPage, visible, token]);

  useLayoutEffect(() => {
    const saved = resume.current;
    const scroller = region.current?.closest(".taro_page");
    if (!saved || !visible || !result || !scroller) return;
    scroller.scrollTop = saved.top;
    resume.current = undefined;
  }, [visible, result]);

  const loadMore = () => {
    if (result && !inFlight.current) void load(result.page + 1);
  };
  const items = result?.items.filter((post) => post.id !== excludedPostId) ?? [];

  return (
    <section ref={region} className="post-results" aria-label={label} aria-busy={loading}>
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
