import { useEffect, useRef, useState } from "react";
import type { Comment } from "@perfectly/contracts";
import { ChevronDown } from "lucide-react";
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

interface Props {
  postId: number;
  parentId?: number;
  revision: number;
  expanded: Set<number>;
  disabled: boolean;
  onToggle: (id: number) => void;
  onReply: (comment: Comment) => void;
  onEdit: (comment: Comment) => void;
  onRemove: (id: number) => void;
  onAccept?: (comment: Comment) => void;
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
  const lastPage = useRef(0);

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

  const isReplyList = parentId !== undefined;
  const label = isReplyList ? "回复" : "评论";
  if (!page && loading) return <PageState kind="loading" message={`正在读取${label}`} />;
  if (!page && failure) return <PageState kind="error" title={`${label}暂时没有加载出来`}
    message={failure.message} retry={() => void load(true)} />;

  return (
    <>
      {page > 0 && !items.length && !failure ? <p className="muted comment-empty" role="status">{`还没有${label}`}</p> : null}
      <ul className={`comment-list${isReplyList ? " comment-list--replies" : ""}`} aria-label={`${label}列表`}>
        {items.map((comment) => (
          <li key={comment.id} className={`comment-list__item${isReplyList ? " comment-list__item--reply" : ""}`}>
            {comment.status === "DELETED" ? <p className="muted comment-deleted">原评论已删除</p> : (
              <>
                {comment.author ? (
                  <div className="comment-author">
                    <Avatar name={comment.author.displayName} src={comment.author.avatarUrl} fileId={comment.author.avatarFileId} size="small" />
                    <div className="comment-author__meta">
                      {socialAvailable && viewerId ? <button type="button" className="text-button comment-author__name"
                        onClick={() => { if (comment.author) openPublicProfile(comment.author.id); }}>{comment.author.displayName}</button>
                        : <strong className="comment-author__name">{comment.author.displayName}</strong>}
                      <time dateTime={comment.createdAt}>{fullDate(comment.createdAt)}</time>
                    </div>
                  </div>
                ) : null}
                {comment.status === "PENDING" ? <p className="detail-restriction comment-badge comment-badge--pending">评论待审核，仅自己可见</p> : null}
                {comment.accepted ? <p className="detail-restriction comment-badge comment-badge--accepted">已采纳</p> : null}
                {comment.body ? <p className="comment-body">{comment.body}</p> : null}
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
                onClick={() => onRemove(comment.id)}>删除评论</button> : null}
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
