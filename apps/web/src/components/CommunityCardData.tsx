import { useEffect, useState } from "react";
import type { CardBinding, CardDataRow, CardInteraction, CardValue, PageResult } from "@perfectly/contracts";
import { cardDataApi } from "@/services/card-data";
import { cardInteractions } from "@/utils/community-cards";

export interface CardDataContext {
  communityId: number;
  pageKey: string;
  versionNo?: number;
  memberView?: boolean;
}

const display = (value: CardValue) => value === null ? "—" : typeof value === "boolean" ? value ? "是" : "否" : value;

export function CommunityCardData({
  cardId, title, description, binding, action, context, onAction, joinAvailable,
}: {
  cardId: string;
  title: string;
  description: string;
  binding: CardBinding;
  action?: CardInteraction;
  context: CardDataContext;
  onAction: (action: CardInteraction, postId?: number) => void;
  joinAvailable: boolean;
}) {
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [filter, setFilter] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState<PageResult<CardDataRow>>();
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const { communityId, pageKey, versionNo } = context;
  useEffect(() => {
    const controller = new AbortController();
    const query = { page, filter };
    setResult(undefined);
    setError("");
    const pending = versionNo === undefined
      ? cardDataApi.preview(communityId, pageKey, binding, query, controller.signal)
      : cardDataApi.published(communityId, pageKey, versionNo, cardId, query, controller.signal);
    void pending.then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "数据暂不可用"); });
    return () => controller.abort();
  }, [communityId, pageKey, versionNo, binding, cardId, page, filter, refresh]);

  const reload = () => setRefresh((count) => count + 1);
  const run = (command: CardInteraction, id?: number) => {
    if (command === "refresh") { reload(); return; }
    if (versionNo === undefined) {
      setFeedback(command === "join-community" ? "预览已模拟提交加入申请" : `预览动作 · ${cardInteractions[command]}`);
      return;
    }
    onAction(command, id);
  };
  if (result?.total === 0 && binding.visibility === "with-data" && !filter && versionNo !== undefined) return null;
  return (
    <section aria-label={title} className="page-card page-card--data">
      <h3 className="page-card__title">{title}</h3>
      {description && <p className="page-card__body">{description}</p>}
      {action === "filter" && <form className="card-data__controls" onSubmit={(event) => {
        event.preventDefault();
        setPage(1);
        setFilter(keyword.trim());
      }}>
        <input className="text-input" aria-label="卡片筛选词" value={keyword} maxLength={80}
          onChange={(event) => setKeyword(event.target.value)} />
        <button type="submit" className="secondary-button">筛选</button>
      </form>}
      {error ? <div role="status" className="card-data__controls">
        <span>卡片数据暂不可用 · {error}</span>
        <button type="button" className="secondary-button" onClick={reload}>重试卡片</button>
      </div> : !result ? <p role="status">正在读取卡片数据</p> : result.items.length === 0 ? <p>没有匹配的数据</p> : (
        <ul className="card-data__rows">
          {result.items.map((row) => <li key={row.id}>
            {action === "post-detail"
              ? <button type="button" className="text-button" onClick={() => run(action, row.id)}>{display(row.title)}</button>
              : <strong>{display(row.title)}</strong>}
            {binding.detailField && <span>{display(row.detail)}</span>}
          </li>)}
        </ul>
      )}
      {result && (result.total > result.pageSize || page > 1) && <div className="card-data__controls">
        <button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页</button>
        <span>第 {page} 页</span>
        <button type="button" className="secondary-button" disabled={page * result.pageSize >= result.total}
          onClick={() => setPage(page + 1)}>下一页</button>
      </div>}
      {action && action !== "filter" && action !== "post-detail" && <button type="button" className="page-card__action"
        disabled={action === "join-community" && versionNo !== undefined && !joinAvailable}
        onClick={() => run(action)}>{cardInteractions[action]}</button>}
      {feedback && <p role="status">{feedback}</p>}
    </section>
  );
}
