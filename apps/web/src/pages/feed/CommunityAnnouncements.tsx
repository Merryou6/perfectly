import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Megaphone, X } from "lucide-react";
import type { CommunityAnnouncement, PageResult } from "@perfectly/contracts";
import { useAdminRead } from "@/components/management/AdminUi";
import { communityAnnouncementsApi } from "@/services/community-announcements";
import { characterCount } from "@/utils/account";
import { fullDate } from "@/utils/date";
import { hasNextPage, mergePages } from "@/utils/pagination";
import "./announcements.css";


const shortDate = new Intl.DateTimeFormat("zh-CN", { month: "short", day: "numeric" });

function AnnouncementRows({ items, onOpen, preview = false, showTime }: {
  items: CommunityAnnouncement[];
  onOpen: (item: CommunityAnnouncement) => void;
  preview?: boolean;
  showTime?: boolean;
}) {
  return <ul className="announcement-rows">
    {items.map((item) => <li key={item.id}>
      <button type="button" className="announcement-row" data-announcement-id={item.id}
        aria-haspopup={preview ? "dialog" : undefined} onClick={() => onOpen(item)}>
        <time dateTime={item.createdAt}>{showTime ? fullDate(item.createdAt) : shortDate.format(new Date(item.createdAt))}</time>
        <span className="announcement-row__text">{item.text.trim().split(/\r?\n/, 1)[0]}</span>
        <ChevronRight size={15} aria-hidden="true" />
      </button>
    </li>)}
  </ul>;
}

function findRow(container: HTMLElement | null, id: number | undefined) {
  return id === undefined ? null : container?.querySelector<HTMLButtonElement>('[data-announcement-id="' + id + '"]');
}

function AnnouncementArticle({ item }: { item: CommunityAnnouncement }) {
  const text = item.text.trim();
  const firstLine = text.split(/\r?\n/, 1)[0];
  const title = characterCount(firstLine) <= 60 ? firstLine : "";
  const body = title ? text.slice(firstLine.length).trimStart() : text;

  return <>
    <time dateTime={item.createdAt}>{fullDate(item.createdAt)}</time>
    {title ? <h2>{title}</h2> : null}
    {body ? <p>{body}</p> : null}
  </>;
}

type LoadPage = typeof communityAnnouncementsApi.list;
function AnnouncementDialog({ id, firstPage, initialItem, onClose, load }: {
  load: LoadPage;
  id: number;
  firstPage: PageResult<CommunityAnnouncement>;
  initialItem: CommunityAnnouncement | null;
  onClose: () => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const article = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const listPosition = useRef({ top: 0, itemId: initialItem?.id });
  const [{ selected, direction }, setView] = useState<{
    selected: CommunityAnnouncement | null;
    direction?: "forward" | "back";
  }>({ selected: initialItem });
  const [items, setItems] = useState(firstPage.items);
  const [lastPage, setLastPage] = useState(firstPage);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const focusAfterLoad = useRef<number>();

  useLayoutEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useLayoutEffect(() => {
    const position = listPosition.current;
    const row = selected ? null : findRow(body.current, position.itemId);
    if (body.current) body.current.scrollTop = selected ? 0 : position.top;
    (selected ? article.current : row ?? heading.current)?.focus({ preventScroll: true });
  }, [selected]);

  useLayoutEffect(() => {
    findRow(body.current, focusAfterLoad.current)?.focus();
    focusAfterLoad.current = undefined;
  }, [items]);

  useEffect(() => () => request.current?.abort(), []);

  const loadMore = async (button: HTMLButtonElement) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError(false);
    try {
      const nextPage = await load(id, lastPage.page + 1, controller.signal);
      if (controller.signal.aborted) return;
      if (document.activeElement === button) {
        focusAfterLoad.current = nextPage.items.find((item) => !items.some(({ id }) => id === item.id))?.id;
      }
      setItems((current) => mergePages(current, nextPage.items));
      setLastPage(nextPage);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  };

  const openItem = (item: CommunityAnnouncement) => {
    listPosition.current = { top: body.current?.scrollTop ?? 0, itemId: item.id };
    setView({ selected: item, direction: "forward" });
  };

  const close = () => {
    const element = dialog.current;
    if (!element?.open || element.dataset.closing) return;
    element.dataset.closing = "true";
    const transitions = element.getAnimations();
    void Promise.allSettled(transitions.map((animation) => animation.finished)).then(() => element.close());
  };

  return <dialog ref={dialog} className="announcement-dialog" aria-label={selected ? "公告详情" : undefined}
    aria-labelledby={selected ? undefined : titleId} onClose={onClose}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <header className="announcement-dialog__header">
      {selected ? <button type="button" className="announcement-link announcement-dialog__back"
        onClick={() => setView({ selected: null, direction: "back" })}>
        <ArrowLeft size={16} aria-hidden="true" /> 全部公告
      </button> : <h2 id={titleId} ref={heading} tabIndex={-1}>社区公告</h2>}
      <button type="button" className="announcement-dialog__close" aria-label="关闭公告" onClick={close}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div className="announcement-dialog__body" ref={body}>
      {selected ? <article key={selected.id} className="announcement-detail" ref={article} tabIndex={-1} data-direction={direction}>
        <AnnouncementArticle item={selected} />
      </article> : <div key="list" className="announcement-dialog__list" data-direction={direction}>
        <AnnouncementRows items={items} onOpen={openItem} />
        {hasNextPage(lastPage) ? <div className="announcement-dialog__footer">
          {error ? <p role="alert">更多公告加载失败</p> : null}
          <button type="button" className="announcement-link" aria-disabled={loading}
            onClick={(event) => void loadMore(event.currentTarget)}>
            {loading ? "正在加载公告" : error ? "重试" : "加载更多公告"}
            <ChevronDown size={15} aria-hidden="true" />
          </button>
        </div> : null}
      </div>}
    </div>
  </dialog>;
}

export function CommunityAnnouncements({ id, refreshKey, recent = false, previewLimit = 3, hideWhenEmpty = false, load = communityAnnouncementsApi.list }: { load?: LoadPage; previewLimit?: number; hideWhenEmpty?: boolean; id: number; refreshKey: number; recent?: boolean }) {
  const headingId = useId();
  const { data, loading, error, retry } = useAdminRead((signal) => load(id, 1, signal), [id, refreshKey, load]);
  const [opening, setOpening] = useState<{
    firstPage: PageResult<CommunityAnnouncement>;
    item: CommunityAnnouncement | null;
  }>();

  if (hideWhenEmpty && !loading && !error && !data?.items?.length) return null;
  return <section className="community-announcements" aria-labelledby={headingId}>
    {recent ? <h3 className="community-announcements__heading" id={headingId}>最近发布</h3> :
      <h2 className="community-announcements__heading" id={headingId}>
        <Megaphone size={17} aria-hidden="true" />社区公告
      </h2>}
    <div className="community-announcements__content">
      {data?.items.length ? <>
        <AnnouncementRows items={data.items.slice(0, previewLimit)} preview showTime={recent} onOpen={(item) => setOpening({ firstPage: data, item })} />
        {data.total > previewLimit ? <footer className="community-announcements__footer">
          <button type="button" className="announcement-link" aria-haspopup="dialog" onClick={() => setOpening({ firstPage: data, item: null })}>
            更多公告 <ChevronRight size={15} aria-hidden="true" />
          </button>
        </footer> : null}
      </> : loading ? <p className="community-announcements__status" role="status">正在加载公告</p> :
        error ? <div className="community-announcements__status" role="alert">
          公告加载失败 <button type="button" className="announcement-link" onClick={retry}>重试</button>
        </div> : <p className="community-announcements__status">暂无公告</p>}
    </div>
    {opening ? <AnnouncementDialog load={load} id={id} firstPage={opening.firstPage} initialItem={opening.item} onClose={() => setOpening(undefined)} /> : null}
  </section>;
}
