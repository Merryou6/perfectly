import { useEffect, useState } from "react";
import type { BackendCommunityCard, BackendCommunityPageSchema, CommunityCardAction, PublishedCommunityPage } from "@perfectly/contracts";
import { request } from "@/services/request";
import { useAuthStore } from "@/store/auth";
import "./CommunityCardRenderer.css";

export type CardRows = { items: Array<Record<string, unknown>>; page: number; pageSize?: number; hidden: boolean };
type Resolved = { action: CommunityCardAction; sectionId?: number; postId?: number; data?: CardRows };
const root = (communityId: number, key: string, id: string) =>
  `/communities/${communityId}/pages/${encodeURIComponent(key)}/cards/${encodeURIComponent(id)}`;
const fieldNames: Record<string, string> = {
  id: "编号", fieldId: "字段编号", key: "字段标识", avatarUrl: "头像链接", name: "名称", description: "介绍", memberCount: "成员", postCount: "帖子", title: "标题", body: "正文",
  displayName: "成员", rank: "名次", value: "数值", user: "成员", author: "作者", section: "分区", createdAt: "时间",
};

export function visibleFields(row: Record<string, unknown>) {
  return Object.entries(row).flatMap(([key, source]) => {
    if (!Object.prototype.hasOwnProperty.call(fieldNames, key)) return [];
    const value = typeof source === "object" && source !== null ? (source as { displayName?: unknown; name?: unknown }).displayName
      ?? (source as { name?: unknown }).name : source;
    if (!["string", "number", "boolean"].includes(typeof value)) return [];
    return [{ label: fieldNames[key], value: String(value) }];
  });
}

export function LiveCommunityCards({ model, communityId, memberView, memberCount, postCount, allowAction, onAction }: {
  model: PublishedCommunityPage; communityId: number; memberView: boolean; memberCount: number; postCount: number;
  allowAction: (action: CommunityCardAction) => boolean;
  onAction: (action: CommunityCardAction, params: { sectionId?: number; postId?: number }) => void;
}) {
  const raw = model.schema as unknown as BackendCommunityPageSchema;
  const token = useAuthStore((state) => state.token);
  const viewerId = useAuthStore((state) => state.user?.id);
  return <section {...cardPageAppearance(raw)} aria-label="社区卡片">
    {raw.cards.filter((card) => card.enabled !== false && (card.access !== "members" || (token && memberView))).map((card) =>
      <LiveCard key={`${model.versionNo}:${card.id}:${viewerId ?? "guest"}`} card={card} url={root(communityId, model.pageKey, card.id)}
        allowAction={allowAction} onAction={onAction} counts={{ memberCount, postCount }} />)}
  </section>;
}

function LiveCard({ card, url, allowAction, onAction, counts }: {
  card: BackendCommunityCard; url: string; counts: { memberCount: number; postCount: number }; allowAction: (action: CommunityCardAction) => boolean;
  onAction: (action: CommunityCardAction, params: { sectionId?: number; postId?: number }) => void;
}) {
  const [result, setResult] = useState<CardRows>();
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bound = Boolean(card.binding);
  useEffect(() => {
    if (!bound) return;
    const controller = new AbortController();
    setError("");
    void request<CardRows>({ path: `${url}/data?page=${page}`, auth: true, signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); }, (err) => {
        if (!controller.signal.aborted) { setResult(undefined); setError(err.message); }
      });
    return () => controller.abort();
  }, [bound, page, url]);

  async function resolve() {
    if (!card.action || busy) return;
    const action = card.action;
    if (!allowAction(action)) return;
    setError(""); setBusy(true);
    try {
      // Logged-out join and publish use the same sign-in path as ordinary feed buttons.
      if (!useAuthStore.getState().token && (action === "join-community" || action === "publish-post")) { onAction(action, {}); return; }
      const returned = await request<Resolved>({ path: `${url}/action`, method: "POST", auth: true });
      if (returned.action === "refresh" && returned.data) { setPage(1); setResult(returned.data); }
      else onAction(returned.action, returned);
    } catch (err) { setError(err instanceof Error ? err.message : "卡片动作不可用"); }
    finally { setBusy(false); }
  }
  if (result?.hidden && page === 1) return null;
  return <article className={`page-card page-card--${card.type}${card.type === "hero" ? " page-card--wide" : ""}`}>
    <h3 className="page-card__title">{card.title}</h3>
    {card.body ? <p className="page-card__body">{card.body}</p> : null}
    {!bound && card.type === "stats" ? <p>{counts.memberCount} 位成员 · {counts.postCount} 篇帖子</p> : null}
    {bound && result ? <>
      {result.items.length ? <ul aria-label={`${card.title}数据`}>{result.items.map((row, index) =>
        <li key={index}>{visibleFields(row).map(({ label, value }) => <div key={label}>{label}：{value}</div>)}</li>)}</ul>
      : <p role="status">暂无数据</p>}
      {page > 1 ? <button type="button" className="text-button" onClick={() => setPage(page - 1)}>上一页</button> : null}
      {card.binding?.source !== "community" && result.items.length > 0 && result.items.length === result.pageSize
        ? <button type="button" className="text-button" onClick={() => setPage(page + 1)}>下一页</button> : null}
    </> : bound && !error ? <p role="status">正在读取卡片数据</p> : null}
    {card.action ? <button type="button" className="page-card__action" disabled={busy || !allowAction(card.action)} onClick={() => void resolve()}>
      {actionLabels[card.action]}
    </button> : null}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </article>;
}

const actionLabels: Record<CommunityCardAction, string> = {
  "browse-posts": "浏览帖子", "publish-post": "发布帖子", "join-community": "加入社区",
  "view-post": "查看帖子", "filter-posts": "筛选帖子", refresh: "刷新数据",
};
export function cardPageAppearance(schema: BackendCommunityPageSchema) {
  const columns = schema.layout?.type === "grid" ? schema.layout.columns : schema.layout?.type === "stack" ? 1 : undefined;
  return {
    className: `card-page card-page--${schema.theme.accent}${columns === 1 ? " card-page--stack" : ""}${columns === 3 ? " card-page--triple" : ""}`,
  };
}

export function LiveCardPreview({ schema, memberView, counts, previewRows }: {
  schema: BackendCommunityPageSchema; memberView: boolean; counts: { memberCount: number; postCount: number };
  previewRows?: Array<{ cardId: string; data: CardRows }>;
}) {
  const rowsByCard = new Map(previewRows?.map(({ cardId, data }) => [cardId, data]));
  const cards = schema.cards.filter((card) => card.enabled !== false && (card.access !== "members" || memberView));
  return <section {...cardPageAppearance(schema)} aria-label="只读卡片预览">
    {cards.map((card) => {
      const rows = rowsByCard.get(card.id);
      if (rows?.hidden) return null;
      return <article key={card.id} className={`page-card page-card--${card.type}${card.type === "hero" ? " page-card--wide" : ""}`}>
        <h3 className="page-card__title">{card.title}</h3>
        {card.body ? <p className="page-card__body">{card.body}</p> : null}
        {!card.binding && card.type === "stats" ? <p>{counts.memberCount} 位成员 · {counts.postCount} 篇帖子</p> : null}
        {card.binding ? rows ? rows.items.length
          ? <ul aria-label={`${card.title}数据`}>{rows.items.map((row, index) => <li key={index}>{visibleFields(row).map(({ label, value }) =>
            <div key={label}>{label}：{value}</div>)}</li>)}</ul>
          : <p>暂无数据</p> : <p className="muted">点「读取预览数据」查看绑定结果</p> : null}
        {card.action ? <button type="button" className="page-card__action" disabled title="预览不会执行动作">{actionLabels[card.action]}</button> : null}
      </article>;
    })}
    {!cards.length ? <p>当前视图没有可见卡片。</p> : null}
  </section>;
}
