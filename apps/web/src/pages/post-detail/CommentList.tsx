import { useEffect, useRef, useState } from "react";
import type { Comment, PollConfig, ScoreConfig, ScoreValue } from "@perfectly/contracts";
import { ChartNoAxesColumn, ChevronDown, Star, Target } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LiveAttachment } from "@/components/media/LivePostMedia";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { PageState } from "@/components/PageState";
import { interactionsApi } from "@/services/api";
import { openPublicProfile } from "@/services/navigation";
import { socialAvailable } from "@/services/social";
import { useAuthStore } from "@/store/auth";
import { fullDate } from "@/utils/date";
import { hasNextPage, mergePages } from "@/utils/pagination";

const pageSize = 20;

export interface CommentReading {
  jump: boolean;
  pages: Map<number, number>;
  expanded: Set<number>;
}

interface Props {
  reading: CommentReading;
  postId: number;
  postAuthorId?: number;
  pollOptions?: PollConfig["options"];
  scoreConfig?: ScoreConfig;
  parentId?: number;
  revision: number;
  expanded: Set<number>;
  disabled: boolean;
  onToggle: (id: number) => void;
  onReply: (comment: Comment) => void;
  onEdit: (comment: Comment) => void;
  onRemove: (comment: Comment) => void;
  onAccept?: (comment: Comment) => void;
}

function CommentBody({ body, pollOptions }: { body: string; pollOptions?: PollConfig["options"] }) {
  // Existing vote comments store their selection as a final line of plain text.
  const summary = pollOptions && /(?:^|\n)(?:已选择 |投票：)([^\n]+)$/.exec(body);
  if (!summary || !pollOptions) return <p className="comment-body">{body}</p>;

  const selection = summary[1];
  const offsets = new Set([0]);
  for (const { label } of pollOptions) {
    for (const offset of [...offsets]) {
      const part = offset ? `、${label}` : label;
      if (selection.startsWith(part, offset)) offsets.add(offset + part.length);
    }
  }
  if (!offsets.has(selection.length)) return <p className="comment-body">{body}</p>;

  const text = body.slice(0, summary.index).trimEnd();
  return <>
    {text && <p className="comment-body">{text}</p>}
    <p className="comment-poll"><span className="comment-poll__label"><ChartNoAxesColumn size={14} aria-hidden="true" />投票选项</span>
      <span className="comment-poll__selection">{selection}</span></p>
  </>;
}

function CommentScore({ rating, config }: { rating: ScoreValue; config?: ScoreConfig }) {
  const label = config?.targets.find(({ id }) => id === rating.targetId)?.label ?? "打分对象";
  const max = config && rating.score <= config.maxScore ? config.maxScore : undefined;
  const filled = max ? Math.min(100, Math.max(0, rating.score / max * 100)) : 100;
  const stars = Array.from({ length: max ? 5 : 1 }, (_, index) => <Star key={index} size={13} />);

  return <p className="comment-poll comment-score">
    <strong className="comment-poll__selection">{label}</strong>
    <span className="comment-score__rating">
      <span className="comment-score__stars" aria-hidden="true">
        {stars}
        <span className="comment-score__fill" style={{ clipPath: `inset(0 ${100 - filled}% 0 0)` }}>{stars}</span>
      </span>
      <span className="comment-score__value">{max ? `${rating.score} / ${max} 分` : `${rating.score} 分`}</span>
    </span>
  </p>;
}

export function CommentList(props: Props) {
  const viewerId = useAuthStore((state) => state.user?.id);
  const { postId, parentId, revision, expanded, disabled, onToggle, onReply, onEdit, onRemove, onAccept } = props;
  const [items, setItems] = useState<Comment[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<{ message: string; refresh: boolean } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const lastPage = useRef(props.reading.pages.get(parentId ?? 0) ?? 0);

  const load = async (refresh: boolean) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const fetchPage = (page: number) => interactionsApi.comments(postId, { page, pageSize, parentId }, controller.signal);
    setLoading(true);
    setFailure(null);
    try {
      const first = await fetchPage(refresh ? 1 : lastPage.current + 1);
      const pageCount = refresh ? Math.min(lastPage.current, Math.ceil(first.total / first.pageSize)) : 1;
      const rest = await Promise.all(Array.from({ length: Math.max(0, pageCount - 1) }, (_, index) => fetchPage(index + 2)));
      controller.signal.throwIfAborted();
      const last = rest.at(-1) ?? first;
      lastPage.current = last.page;
      props.reading.pages.set(parentId ?? 0, last.page);
      setPage(last.page);
      setItems((previous) => mergePages(refresh ? [] : previous, [first, ...rest].flatMap((result) => result.items)));
      setMore(hasNextPage(last));
    } catch (err) {
      if (!controller.signal.aborted) setFailure({ message: err instanceof Error ? err.message : "评论加载失败", refresh });
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void load(true);
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [postId, parentId, revision]);

  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (parentId !== undefined || !page || !props.reading.jump) return;
    props.reading.jump = false;
    list.current?.closest(".post-comments")?.scrollIntoView({ block: "start" });
  }, [page, parentId, props.reading]);

  const isReplyList = parentId !== undefined;
  const label = isReplyList ? "回复" : "评论";
  if (!page && loading) return <PageState kind="loading" message={`正在读取${label}`} />;
  if (!page && failure) return <PageState kind="error" title={`${label}暂时没有加载出来`}
    message={failure.message} retry={() => void load(true)} />;

  return (
    <>
      {page > 0 && !items.length && !failure ? <p className="muted comment-empty" role="status">{`还没有${label}`}</p> : null}
      <ul ref={list} className={`comment-list${isReplyList ? " comment-list--replies" : ""}`} aria-label={`${label}列表`}>
        {items.map((comment) => (
          <li key={comment.id} className={`comment-list__item${isReplyList ? " comment-list__item--reply" : ""}`}>
            {comment.status === "DELETED" ? <p className="muted comment-deleted">原评论已删除</p> : (
              <>
                {comment.author ? (
                  <div className="comment-author">
                    <Avatar name={comment.author.displayName} src={comment.author.avatarUrl} fileId={comment.author.avatarFileId} size={isReplyList ? "small" : "medium"} />
                    <div className="comment-author__meta">
                      {!isReplyList && comment.floorNo && <span className="dc-floor">{comment.floorNo}楼</span>}
                      {socialAvailable && viewerId ? <button type="button" data-leave-post className="text-button comment-author__name"
                        onClick={() => { if (comment.author) openPublicProfile(comment.author.id); }}>{comment.author.displayName}</button>
                        : <strong className="comment-author__name">{comment.author.displayName}</strong>}
                      {props.postAuthorId !== undefined && comment.author.id === props.postAuthorId ? <span className="comment-author__op">楼主</span> : null}
                      <time dateTime={comment.createdAt}>{fullDate(comment.createdAt)}</time>
                    </div>
                  </div>
                ) : null}
                {comment.status === "PENDING" ? <p className="detail-restriction comment-badge comment-badge--pending">评论待审核，仅自己可见</p> : null}
                {comment.accepted ? <p className="detail-restriction comment-badge comment-badge--accepted">已采纳</p> : null}
                {comment.body ? <CommentBody body={comment.body} pollOptions={isReplyList ? undefined : props.pollOptions} /> : null}
                {comment.score && <CommentScore rating={comment.score} config={props.scoreConfig} />}
                {comment.prediction && <p className="comment-poll">
                  <span className="comment-poll__label"><Target size={14} aria-hidden="true" />竞猜选项</span>
                  <span className="comment-poll__selection">{comment.prediction.label}</span>
                </p>}
                {comment.liveAttachments?.length ? <div className="post-attachments comment-attachments" aria-label="评论附件">
                  {comment.liveAttachments.map((file) => <LiveAttachment key={file.id} file={file} />)}
                </div> : null}
                {comment.attachments.length ? (
                  <div className="post-attachments comment-attachments" aria-label="评论附件">
                    {comment.attachments.map(({ fileId, file, altText }) => (
                      <MediaAttachment key={fileId} file={file} altText={altText} active />
                    ))}
                  </div>
                ) : null}
              </>
            )}
            <div className="interaction-actions comment-ops">
              {onAccept && !isReplyList && !comment.accepted && comment.author?.id !== viewerId && comment.status === "PUBLISHED" ? (
                <button type="button" className="text-button comment-action-btn" disabled={disabled || loading} onClick={() => onAccept(comment)}>采纳回答</button>
              ) : null}
              {comment.actions.reply ? <button type="button" className="text-button comment-action-btn" disabled={disabled || loading}
                onClick={() => onReply(comment)}>回复</button> : null}
              {comment.actions.edit ? <button type="button" className="text-button comment-action-btn" disabled={disabled || loading}
                onClick={() => onEdit(comment)}>编辑评论</button> : null}
              {comment.actions.remove ? <button type="button" className="text-button comment-action-btn comment-remove" disabled={disabled || loading}
                onClick={() => onRemove(comment)}>删除评论</button> : null}
              {comment.replyCount || expanded.has(comment.id) ? (
                <button type="button" className="text-button comment-action-btn comment-toggle" aria-expanded={expanded.has(comment.id)} onClick={() => onToggle(comment.id)}>
                  {expanded.has(comment.id) ? "收起回复" : `查看 ${comment.replyCount} 条回复`}
                  <ChevronDown size={14} className="comment-toggle__icon" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {expanded.has(comment.id) ? <CommentList {...props} parentId={comment.id} /> : null}
          </li>
        ))}
      </ul>
      {failure ? (
        <div className="interaction-actions comment-retry">
          <span className="form-error" role="alert">{failure.message}</span>
          <button className="secondary-button" type="button" onClick={() => void load(failure.refresh)}>{`重试${label}`}</button>
        </div>
      ) : null}
      {loading ? <p className="muted comment-loading" role="status">{`正在读取${label}`}</p> :
        more && !failure ? (
          <div className="comment-more">
            <button className="secondary-button" type="button" onClick={() => void load(false)}>{`加载更多${label}`}</button>
          </div>
        ) : null}
    </>
  );
}
