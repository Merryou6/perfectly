import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import { Check, ChevronLeft, CircleCheck, Ellipsis, EyeOff, FileText, Files, Inbox, ListFilter, MessageCircle, RefreshCw, ShieldCheck } from "lucide-react";
import type { CommunityAdminDetail, ModerationItem, ModerationItemDetail, ModerationQuery, ModerationVerdict } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { DropdownSelect } from "@/components/DropdownSelect";
import { AdminPager, AdminRead, useAdminRead, useAdminWrite } from "@/components/management/AdminUi";
import { AuditList, ReviewHistory, ReviewMedia, recommendationLabels, riskLabels, reviewStatuses, reviewTypes, reviewVerdicts } from "@/components/management/ContentReviewPanel";
import { PollDeadlinePicker } from "@/components/special-posts/PollDeadlinePicker";
import { moderationApi, ReviewReadbackError } from "@/services/moderation";
import { confirmAction } from "@/services/navigation";
import { ApiError } from "@/services/transport";
import "./review.css";

const beijingTime = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
function QueueTime({ value }: { value: string }) {
  const date = beijingTime.format(new Date(value));
  const today = beijingTime.format(Date.now()).slice(0, 10);
  return <time dateTime={value} title={date + "（北京时间）"}>{date.startsWith(today) ? date.slice(-5) : date.slice(0, 10)}</time>;
}
const keyOf = ({ type, id }: ModerationItem) => `${type}:${id}`;
const types = Object.entries(reviewTypes).filter(([type]) => !__MOCK_MODE__ || ["POST", "COMMENT", "FILE"].includes(type));
const statuses = Object.entries(reviewStatuses).filter(([status]) => __MOCK_MODE__ || status !== "REJECTED");
const options = (pairs: string[][]) => pairs.map(([value, label]) => ({ value, label }));
const icons = { POST: FileText, COMMENT: MessageCircle, CHANNEL_MESSAGE: MessageCircle, FILE: Files, COMMENT_ATTACHMENT: Files };
export interface ReviewMemory {
  query: ModerationQuery;
  key?: string;
  listTop?: number;
  articleTop?: number;
  reasons?: Map<string, string>;
}
interface Props {
  community: CommunityAdminDetail;
  memory: ReviewMemory;
  onCount: (total: number | undefined) => void;
  onSaved: () => void;
  requests?: number;
  navigate: (tab: "requests" | "policy") => void;
}

export function ReviewWorkspace({ community, memory, onCount, onSaved, requests, navigate }: Props) {
  const [query, setQuery] = useState(memory.query);
  const [selected, select] = useState(memory.key);
  const [expanded, expand] = useState(false);
  const [phone, setPhone] = useState(() => matchMedia("(max-width: 739px)").matches);
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<ModerationItemDetail>();
  const historyDialog = useRef<HTMLDialogElement>(null);
  const [visible, setVisible] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const { id, sections } = community;
  const result = useAdminRead(signal => moderationApi.list({ ...query, communityId: id }, signal), [query, id]);
  const data = !result.loading && !result.error ? result.data : undefined;
  const active = data?.items.find(item => keyOf(item) === selected) ?? data?.items[0];
  const filters = [query.targetId && "#" + query.targetId, query.keyword, query.author, sections.find(s => s.id === query.sectionId)?.name, query.dateFrom, query.dateTo].filter(Boolean);
  const filtered = !!(filters.length || query.type);
  const showing = !!active && (!phone || open);
  const update = (next: ModerationQuery) => {
    memory.query = next;
    memory.listTop = 0;
    setQuery(next);
    setOpen(false);
    expand(false);
    setNotice(undefined);
  };
  const back = () => { restoreFocus.current = true; setOpen(false); };
  useDidHide(() => setVisible(false));
  useDidShow(() => setVisible(true));
  useEffect(() => {
    const media = matchMedia("(max-width: 739px)");
    const resize = () => { setPhone(media.matches); setOpen(false); };
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (!filtered && query.status === "PENDING" && !result.loading) onCount(data?.total);
  }, [filtered, query, result.loading, data, onCount]);
  useLayoutEffect(() => {
    if (!data || !list.current || expanded) return;
    if (active && memory.key !== keyOf(active)) {
      memory.key = keyOf(active);
      select(memory.key);
      memory.articleTop = 0;
    }
    if (!phone || !open) {
      list.current.scrollTop = memory.listTop ?? 0;
      if (restoreFocus.current) {
        const row = list.current.querySelector<HTMLButtonElement>("[aria-pressed=true]") ?? list.current.querySelector("button");
        row?.focus({ preventScroll: true });
        row?.scrollIntoView({ block: "nearest" });
        restoreFocus.current = false;
      }
    }
  }, [data, active, memory, open, phone, expanded]);
  const saved = (item: ModerationItemDetail) => {
    if (!data || memory.query !== query || memory.key !== keyOf(item)) { onSaved(); result.retry(); return; }
    const index = data.items.findIndex(row => keyOf(row) === keyOf(item));
    if (query.status && query.status !== item.status) {
      const next = data.items[index + 1] ?? data.items[index - 1];
      select(next && keyOf(next));
    }
    memory.articleTop = 0;
    back();
    if (query.status && query.status !== item.status && data.page > 1 && data.items.length === 1) update({ ...query, page: data.page - 1 });
    else result.retry();
    setNotice(item);
    onSaved();
  };
  const sectionName = (item: ModerationItem) => sections.find(s => s.id === item.sectionId)?.name ??
    (item.type === "FILE" ? "社区云盘" : item.type === "CHANNEL_MESSAGE" ? "社区频道" : item.sectionId ? `分区 #${item.sectionId}` : "");
  return <div className={`review-workspace${showing ? " has-detail" : ""}`} onKeyDown={event => {
    if (event.key === "Escape" && phone && open) back();
  }}>
    <section className="review-queue" aria-label="审核队列">
      <div className="review-tools">
        <div className="review-heading"><h2>内容审核</h2>{data && <span>{data.total} 条</span>}
          <button className="text-button" onClick={() => navigate("policy")}><ShieldCheck size={16} />策略</button>
          <button className="text-button" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            <ListFilter size={16} />筛选{filters.length ? "（" + filters.length + "）" : ""}</button></div>
        <div className="review-filters">
          <DropdownSelect label="内容状态" value={query.status ?? ""} options={[{ value: "", label: "全部状态" }, ...options(statuses)]}
            onChange={value => update({ ...query, status: value as ModerationQuery["status"] || undefined, page: 1 })} />
          <DropdownSelect label="内容类型" value={query.type ?? ""} options={[{ value: "", label: "全部类型" }, ...options(types)]}
            onChange={value => update({ ...query, type: value as ModerationQuery["type"] || undefined, page: 1 })} />
        </div>
        {!expanded && !!filters.length && <small>{filters.join(" · ")}</small>}
      </div>
      {notice && <div className="review-notice">
        <span role="status">{reviewTypes[notice.type]} #{notice.id} · {reviewStatuses[notice.status]}</span>
        <button className="text-button" aria-haspopup="dialog" onClick={() => historyDialog.current?.showModal()}>查看记录</button>
        <dialog className="review-history" ref={historyDialog} aria-label="处置记录">
          <div className="admin-editor-heading"><h3>{reviewTypes[notice.type]} #{notice.id} · 处置记录</h3>
            <button className="text-button" onClick={() => historyDialog.current?.close()}>关闭</button></div>
          <AuditList items={notice.audit} />
        </dialog>
      </div>}
      <div className="review-results" ref={list} onScroll={event => { if (data && !expanded) memory.listTop = event.currentTarget.scrollTop; }}>
        {expanded ? <FilterForm query={query} community={community} apply={update} /> :
          <AdminRead result={result}>{page => page.items.length ? <>
            <ul aria-label="审核内容列表">{page.items.map(item => {
              const Icon = icons[item.type];
              return <li key={keyOf(item)}><button type="button" aria-label={`查看${reviewTypes[item.type]} ${item.id}`}
                aria-pressed={active === item} onClick={() => {
                  memory.listTop = list.current?.scrollTop;
                  if (active !== item) memory.articleTop = 0;
                  select(keyOf(item)); setOpen(true); setNotice(undefined);
                }}>
                <span><Icon size={15} />{[reviewTypes[item.type], sectionName(item)].filter(Boolean).join(" · ")}<QueueTime value={item.createdAt} /></span>
                <strong>{item.title || item.body || "附件内容"}</strong>
                <span>{item.author.displayName} · {reviewStatuses[item.status]}<small>#{item.id}</small></span>
              </button></li>;
            })}</ul>
            <AdminPager result={page} onPage={page => update({ ...query, page })} />
          </> : <div className="review-empty"><CircleCheck size={28} />
            <h3>{filtered ? "没有匹配的内容" : query.status === "PENDING" ? "暂无待审核内容" : "暂无符合条件的内容"}</h3>
            {(filtered || query.status) && <button className="secondary-button" onClick={() => update({ page: 1, status: filtered ? query.status : undefined })}>{filtered ? "清除筛选" : "查看全部内容"}</button>}
            {query.status === "PENDING" && !filtered && <button className="text-button" onClick={() => navigate("requests")}>查看加入申请{requests ? `（${requests}）` : ""}</button>}
          </div>}</AdminRead>}
      </div>
    </section>
    {showing && active ? <section className="review-reading" aria-label="审核详情">
      {phone && <button type="button" className="text-button review-back" autoFocus onClick={back}><ChevronLeft size={17} />返回列表</button>}
      <ReviewDetail key={keyOf(active)} communityName={community.name} item={active} visible={visible} section={sectionName(active)} memory={memory} onSaved={saved} />
    </section> : <div className="review-empty review-placeholder"><Inbox size={34} /><h3>{community.name}</h3>
      <p>{data && !data.items.length ? "切换状态或调整筛选，查看其他内容和处置记录。" : "选择内容查看详情"}</p></div>}
  </div>;
}

function FilterForm({ query, community, apply }: { query: ModerationQuery; community: CommunityAdminDetail; apply: (next: ModerationQuery) => void }) {
  const [draft, set] = useState(query);
  const [search, setSearch] = useState(query.targetId ? "#" + query.targetId : query.keyword ?? "");
  const term = search.trim();
  const byId = /^#?[0-9]+$/.test(term);
  const number = byId ? Number(term.replace(/^#/, "")) : undefined;
  const badNumber = number !== undefined && (number < 1 || number > 2147483647);
  const invalid = draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo;
  return <form className="review-advanced" onSubmit={e => {
    e.preventDefault();
    if (!invalid && !badNumber) apply({ ...draft, targetId: number, keyword: byId ? undefined : term || undefined, page: 1, author: draft.author?.trim() || undefined });
  }}>
    <label className="management-field">内容编号或关键词<input className="text-input" maxLength={100} value={search}
      placeholder="如 #52、帖子标题或正文" onChange={e => setSearch(e.target.value)} /></label>
    {badNumber && <p role="alert">请输入有效的内容编号</p>}
    <label className="management-field">作者<input className="text-input" value={draft.author ?? ""} maxLength={64} onChange={e => set({ ...draft, author: e.target.value })} /></label>
    <label className="management-field">所属分区<DropdownSelect label="所属分区" value={draft.sectionId ?? ""}
      options={[{ value: "", label: "全部分区" }, ...community.sections.map(s => ({ value: s.id, label: s.name }))]}
      onChange={value => set({ ...draft, sectionId: Number(value) || undefined })} /></label>
    <PollDeadlinePicker label="发布起日（北京时间）" title="选择发布起日" hint="可留空" mode="date" value={draft.dateFrom ?? ""}
      onChange={dateFrom => set({ ...draft, dateFrom: dateFrom || undefined })} disabled={false} />
    <PollDeadlinePicker label="发布止日（北京时间）" title="选择发布止日" hint="可留空" mode="date" value={draft.dateTo ?? ""}
      onChange={dateTo => set({ ...draft, dateTo: dateTo || undefined })} disabled={false} />
    {invalid && <p role="alert">起日不能晚于止日</p>}
    <div className="management-actions"><button type="button" className="secondary-button" onClick={() => apply({ status: query.status, page: 1 })}>清除筛选</button>
      <button className="primary-button" disabled={!!invalid || badNumber}>应用筛选</button></div>
  </form>;
}

function ReviewDetail({ item, communityName, section, visible, memory, onSaved }: {
  communityName: string;
  item: ModerationItem; section: string; visible: boolean; memory: ReviewMemory; onSaved: (next: ModerationItemDetail) => void;
}) {
  const result = useAdminRead(signal => moderationApi.detail(item.type, item.id, signal), [item.type, item.id]);
  const article = useRef<HTMLDivElement>(null);
  const write = useAdminWrite();
  const [reason, setReason] = useState(memory.reasons?.get(keyOf(item)) ?? "");
  const [more, setMore] = useState(false);
  const [stale, setStale] = useState(false);
  useLayoutEffect(() => {
    if (article.current && !result.loading) article.current.scrollTop = memory.articleTop ?? 0;
  }, [memory, result.loading]);
  return <AdminRead result={result}>{detail => {
    if (detail.communityId !== item.communityId || keyOf(detail) !== keyOf(item)) return <p role="alert">内容归属已变化，请刷新列表。</p>;
    const review = [...detail.reviews].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    const restore = detail.status === "HIDDEN";
    const decide = (verdict: ModerationVerdict) => void write.run(async () => {
      if (!reason.trim()) throw new Error("请填写处置原因");
      const action = verdict === "RESTORE" || (restore && verdict === "PASS") ? "恢复公开" : reviewVerdicts[verdict];
      if ((verdict !== "PASS" || restore) && !await confirmAction({ title: action + reviewTypes[detail.type],
        content: `《${communityName}》· ${detail.title || reviewTypes[detail.type]} #${detail.id} · ${reason.trim()}。${verdict === "DELETE" ? "删除后无法恢复。" : "确认后将更新用户可见状态。"}`,
        confirmText: action === "恢复公开" ? "确认恢复" : "确认" + action })) return false;
      try {
        const next = await moderationApi.review(detail.type, detail.id, { verdict, reason: reason.trim(), revision: detail.revision });
        memory.reasons?.delete(keyOf(item));
        onSaved(next);
      } catch (error) {
        if (error instanceof ReviewReadbackError) {
          memory.reasons?.delete(keyOf(item));
          setReason("");
          setStale(true);
        } else if (error instanceof ApiError && error.statusCode === 409) {
          setStale(true);
          throw new Error("此内容已被其他人处理，请重新读取后再判断。");
        }
        throw error;
      }
    });
    const secondary = detail.allowed.filter(v => v === "DELETE" || v === "REJECT");
    return <>
      <div className="review-scroll" ref={article} onScroll={e => { memory.articleTop = e.currentTarget.scrollTop; }}>
        <article className="management-panel review-article">
          <div className="review-meta"><span data-pending={detail.status === "PENDING"}>{reviewStatuses[detail.status]}</span>
            {reviewTypes[item.type]} #{item.id}<span>{section}</span>
            <button className="icon-button" aria-label="重新读取内容" disabled={write.pending} onClick={() => { setStale(false); write.clearError(); result.retry(); }}><RefreshCw size={15} /></button>
          </div>
          <h2>{detail.title || `${reviewTypes[item.type]}详情`}</h2>
          <div className="review-author"><Avatar name={detail.author.displayName} src={detail.author.avatarUrl} fileId={detail.author.avatarFileId} />
            <strong>{detail.author.displayName}</strong><span>@{detail.author.username}</span><time>{beijingTime.format(new Date(detail.createdAt))}</time></div>
          {detail.body && <p className="management-content">{detail.body}</p>}
          <ReviewMedia item={detail} visible={visible} />
          {review && <div className="review-advice">
            <strong><ShieldCheck size={17} />{review.fallbackReason
              ? review.fallbackReason + "，已按社区规则" + (review.recommendation ? recommendationLabels[review.recommendation] : "处理")
              : review.recommendation ? "模型建议" + recommendationLabels[review.recommendation] : "模型审核"}</strong>
            {review.risk && <b>{review.fallbackReason && "备用策略 · "}{riskLabels[review.risk]}</b>}
            <p>{[review.rationale, ...review.labels].filter(Boolean).join(" · ")}</p>
          </div>}
          <details><summary>模型调用记录（{detail.reviews.length}）</summary><ReviewHistory item={detail} /></details>
          <details><summary>处置记录（{detail.audit.length}）</summary><AuditList items={detail.audit} /></details>
        </article>
      </div>
      {!!detail.allowed.length && <div className="review-decision">
        <fieldset disabled={write.pending || stale}>
          <label className="management-field">处置原因<input className="text-input" required maxLength={255} placeholder="填写判断依据，提交后写入记录" value={reason}
            onChange={e => {
              const value = e.target.value;
              setReason(value);
              if (value) (memory.reasons ??= new Map()).set(keyOf(item), value);
              else memory.reasons?.delete(keyOf(item));
            }} /></label>
          <div className="management-actions">
            {!!secondary.length && <button className="text-button" aria-expanded={more} onClick={() => setMore(!more)}><Ellipsis size={16} />更多</button>}
            {more && secondary.map(v => <button className="text-button admin-danger" key={v} onClick={() => decide(v)}>{reviewVerdicts[v]}</button>)}
            <div className="review-spacer" />
            {detail.allowed.includes("HIDE") && <button className="secondary-button" onClick={() => decide("HIDE")}><EyeOff size={16} />隐藏</button>}
            {detail.allowed.includes("RESTORE") && <button className="primary-button" onClick={() => decide("RESTORE")}>恢复公开</button>}
            {detail.allowed.includes("PASS") && <button className="primary-button" onClick={() => decide("PASS")}><Check size={16} />{restore ? "恢复公开" : "通过"}</button>}
          </div>
        </fieldset>
        {write.pending && <p role="status">正在提交处置…</p>}
        {write.error && <p role="alert" className="form-error">{write.error}</p>}
        {stale && <button className="text-button" onClick={() => { setStale(false); write.clearError(); result.retry(); }}>重新读取最新结果</button>}
      </div>}
    </>;
  }}</AdminRead>;
}
