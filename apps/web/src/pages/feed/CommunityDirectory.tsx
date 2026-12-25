import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, LoaderCircle } from "lucide-react";
import type { CommunitySummary, PageResult } from "@perfectly/contracts";
import { CommunityIcon } from "@/components/CommunityIcon";
import { communitiesApi } from "@/services/api";
import { hasNextPage, mergePages } from "@/utils/pagination";

const PAGE_SIZE = 4;

interface DirectoryProps {
  items: CommunitySummary[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  footer: ReactNode;
}

export function useCommunityDirectory() {
  const [result, setResult] = useState<PageResult<CommunitySummary> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [failedPage, setFailedPage] = useState(1);
  const pending = useRef<Promise<PageResult<CommunitySummary> | null> | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const load = (page = 1) => {
    if (pending.current) return pending.current;
    setLoading(true);
    setError("");
    const request = communitiesApi.list({ page, pageSize: PAGE_SIZE }).then((next) => {
      if (active.current) {
        setResult((current) => ({
          ...next,
          items: mergePages(page === 1 ? [] : current?.items ?? [], next.items),
        }));
      }
      return active.current ? next : null;
    }, (err: unknown) => {
      if (active.current) {
        setFailedPage(page);
        setError(err instanceof Error ? err.message : "社区列表加载失败");
      }
      return null;
    }).finally(() => {
      pending.current = null;
      if (active.current) setLoading(false);
    });
    pending.current = request;
    return request;
  };

  return { result, loading, error, failedPage, load };
}

export function DirectoryFooter({
  directory, onLoad,
}: { directory: ReturnType<typeof useCommunityDirectory>; onLoad: (page: number) => void }) {
  const { result, loading, error, failedPage } = directory;
  if (loading) {
    return <span className="community-directory-status" role="status"><LoaderCircle size={15} className="spin" />加载社区列表</span>;
  }
  if (error) {
    return (
      <div className="community-directory-status" role="alert">
        <span>{error}</span>
        <button type="button" className="secondary-button" onClick={() => onLoad(failedPage)}>重试社区列表</button>
      </div>
    );
  }
  if (result && hasNextPage(result)) {
    return (
      <button type="button" className="secondary-button community-directory-footer__more" onClick={() => onLoad(result.page + 1)}>
        <ChevronDown size={15} aria-hidden="true" />
        加载更多社区
      </button>
    );
  }
  return result && result.total > 0 ? <span className="community-directory-status">共 {result.total} 个社区</span> : null;
}

export function CommunityDirectory({ items, selectedId, onSelect, footer }: DirectoryProps) {
  return (
    <nav className="community-directory" aria-label="社区列表">
      <p className="feed-sidebar__eyebrow">浏览社区</p>
      <div className="community-nav">
        {items.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`community-nav__item ${item.id === selectedId ? "community-nav__item--active" : ""}`}
            aria-current={item.id === selectedId ? "true" : undefined}
            onClick={() => onSelect(item.id)}
          >
            <span className="community-nav__mark" aria-hidden="true">
              <CommunityIcon id={item.id} name={item.name} size={15} />
            </span>
            <span className="community-nav__copy">
              <span className="community-nav__name">{item.name}</span>
              <span className="community-nav__meta">{item.description || `${item.memberCount} 位成员`}</span>
            </span>
          </button>
        ))}
      </div>
      {footer ? <div className="community-directory-footer">{footer}</div> : null}
    </nav>
  );
}
