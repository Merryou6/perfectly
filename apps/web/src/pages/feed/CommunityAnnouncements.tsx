import { useState } from "react";
import { AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { liveHooks } from "@/services/live-hooks";

export function CommunityAnnouncements({ id, showEmpty = false }: { id: number; showEmpty?: boolean }) {
  const [page, setPage] = useState(1);
  const announcements = useAdminRead((signal) => liveHooks.announcements(id, page, signal), [id, page]);
  if (!showEmpty && !announcements.data?.total && !announcements.error) return null;
  return <section className="management-panel" aria-label="社区公告">
    <h2>社区公告</h2>
    <AdminRead result={announcements}>{({ items, total, pageSize }) => <>
      {!total ? <p role="status">当前没有社区公告</p> : null}
      <ul>{items.map(({ id, text, createdAt }) => <li key={id}>{text} <time dateTime={createdAt}>{new Date(createdAt).toLocaleString("zh-CN")}</time></li>)}</ul>
      {total > pageSize && <div className="management-actions">
        <button type="button" className="secondary-button" disabled={page === 1} onClick={() => setPage(page - 1)}>上一页公告</button>
        <button type="button" className="secondary-button" disabled={page * pageSize >= total} onClick={() => setPage(page + 1)}>下一页公告</button>
      </div>}
    </>}</AdminRead>
  </section>;
}
