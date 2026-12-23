import { useEffect, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import type { Comment, CommentWriteResult, Post, PostInteractionState } from "@perfectly/contracts";
import { ArrowUp, MessageSquare } from "lucide-react";
import { PageState } from "@/components/PageState";
import { isSpecialType, specialPosts } from "@/components/special-posts/registry";
import "@/components/special-posts/special-posts.css";
import { LiveSpecialPanel } from "./LiveSpecialPanel";
import { liveSpecialApi } from "@/services/live-special";
import { useAuthStore } from "@/store/auth";
import { interactionsApi } from "@/services/api";
import { confirmAction, openLogin } from "@/services/navigation";
import { CommentEditor, type CommentTarget } from "./CommentEditor";
import { CommentList } from "./CommentList";
import { PostRating } from "./PostRating";
import "./interactions.css";

export function PostInteractions({ post, showComments = false }: { post: Post; showComments?: boolean }) {
  const [state, setState] = useState<PostInteractionState | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [specialRevision, setSpecialRevision] = useState(0);
  const [acceptedRevision, reloadAccepted] = useState(0);
  const [attachedComment, setAttachedComment] = useState<CommentWriteResult | null>(null);
  const SpecialPanel = __MOCK_MODE__ && isSpecialType(post.postType) ? specialPosts[post.postType].Panel : null;

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void interactionsApi.get(post.id, controller.signal).then(setState, (err: Error) => {
      if (!controller.signal.aborted) setError(err.message);
    });
    return () => controller.abort();
  }, [post.id, attempt]);

  useEffect(() => {
    if (showComments && state) void Taro.pageScrollTo({ selector: "#post-comments", duration: 0 });
  }, [showComments, state]);

  if (error) return <PageState kind="error" title="互动信息暂时没有加载出来"
    message={error} retry={() => setAttempt(attempt + 1)} />;
  if (!state) return <PageState kind="loading" message="正在读取评论和评分" />;
  const commentContext = { communityId: post.community.id, maxLength: state.comments.maxBodyLength, permission: state.comments.create };

  return (
    <div className="post-interactions">
      {SpecialPanel ? <SpecialPanel postId={post.id} attachedComment={commentContext} onComment={setAttachedComment} /> : null}
      {!__MOCK_MODE__ && isSpecialType(post.postType) ? <LiveSpecialPanel key={acceptedRevision} postId={post.id}
        attachedComment={commentContext} onAttachedComment={setAttachedComment}
        onComment={() => setSpecialRevision((current) => current + 1)} /> : null}
      {state.rating ? <PostRating postId={post.id} initial={state.rating} /> : null}
      <PostComments post={post} initial={state} attachedComment={attachedComment} specialRevision={specialRevision} onAccepted={() => reloadAccepted((current) => current + 1)} />
    </div>
  );
}

function PostComments({ post, initial, attachedComment, specialRevision, onAccepted }: {
  post: Post; initial: PostInteractionState; attachedComment: CommentWriteResult | null; specialRevision: number; onAccepted: () => void;
}) {
  const viewerId = useAuthStore((state) => state.user?.id);
  const token = useAuthStore((state) => state.token);
  const sameSession = () => token === useAuthStore.getState().token;
  const [target, setTarget] = useState<CommentTarget | null>(null);
  const [expanded, setExpanded] = useState(new Set<number>());
  const [count, setCount] = useState(initial.commentCount);
  const [revision, setRevision] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const { create, maxBodyLength } = initial.comments;
  const pollOptions = post.postType === "POLL" && post.typeConfig && "options" in post.typeConfig ? post.typeConfig.options : undefined;
  const scoreConfig = post.postType === "SCORE" && post.typeConfig && "targets" in post.typeConfig ? post.typeConfig : undefined;

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (attachedComment) {
      setCount(attachedComment.commentCount);
      setRevision((current) => current + 1);
      if (attachedComment.comment?.score) setFeedback(attachedComment.comment.status === "PENDING" ? "评分评论已提交审核"
        : attachedComment.comment.status === "PUBLISHED" ? "评分评论已发布" : "评分评论未公开");
      if (attachedComment.comment?.prediction) setFeedback(attachedComment.comment.status === "PENDING" ? "竞猜评论已提交审核"
        : attachedComment.comment.status === "PUBLISHED" ? "竞猜评论已发布" : "竞猜评论未公开");
    }
  }, [attachedComment]);
  useEffect(() => {
    if (!specialRevision) return;
    const controller = new AbortController();
    void interactionsApi.get(post.id, controller.signal).then((latest) => setCount(latest.commentCount), () => {});
    setRevision((current) => current + 1);
    return () => controller.abort();
  }, [specialRevision, post.id]);
  useEffect(() => {
    if (target) editor.current?.querySelector("textarea")?.focus();
  }, [target]);

  const showEditor = (next: CommentTarget) => {
    if (pending.current || target) return;
    setTarget(next);
    setFeedback("");
    setError("");
  };

  const updateCount = (result: CommentWriteResult) => {
    setCount(result.commentCount);
    setRevision((current) => current + 1);
  };

  const saved = (result: CommentWriteResult) => {
    updateCount(result);
    const comment = result.comment;
    const parentId = comment?.parentId;
    if (parentId != null) setExpanded((current) => new Set([...current, parentId]));
    setFeedback(comment && (comment.status === "REJECTED" || comment.status === "HIDDEN") ? comment.moderation?.reason ?? "评论未通过审核"
      : comment?.status === "PENDING" ? "评论已提交，等待审核"
      : comment?.moderation?.fallback ? comment.moderation.reason
      : target?.kind === "edit" ? "评论已保存" : parentId != null ? "回复已发布" : "评论已发布");
    setTarget(null);
  };

  const remove = async (id: number) => {
    if (pending.current || target) return;
    const controller = new AbortController();
    pending.current = controller;
    setRemoving(true);
    setError("");
    setFeedback("");
    try {
      const confirmed = await confirmAction({
        title: "删除评论", content: "删除后无法恢复，确定继续吗？", confirmText: "删除",
      });
      if (!confirmed || controller.signal.aborted || !sameSession()) return;
      const result = await interactionsApi.remove(id, controller.signal);
      if (!controller.signal.aborted && sameSession()) {
        updateCount(result);
        setFeedback("评论已删除");
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "评论删除失败");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setRemoving(false);
    }
  };

  const accept = async (comment: Comment) => {
    if (pending.current || target) return;
    const controller = new AbortController();
    pending.current = controller;
    setRemoving(true); setError(""); setFeedback("");
    try {
      if (!sameSession()) return;
      await liveSpecialApi.resolve(post.id, { commentId: comment.id }, controller.signal);
      if (controller.signal.aborted || !sameSession()) return;
      setRevision((current) => current + 1); setFeedback("已采纳该回答"); onAccepted();
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "采纳失败");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setRemoving(false);
    }
  };

  const toggle = (id: number) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const openReply = (comment: Comment) => showEditor({ kind: "reply", comment });
  const openEdit = (comment: Comment) => showEditor({ kind: "edit", comment });

  return (
    <section className="post-comments" id="post-comments" aria-label="帖子评论">
      <div className="interaction-heading">
        <h2><MessageSquare size={19} className="comment-heading-icon" aria-hidden="true" />评论 <span className="comment-count">{count}</span></h2>
        {create.allowed ? (
          <div className={`comment-action-bar${target ? " comment-action-bar--inline" : ""}`}>
            <button type="button" className="comment-compose-trigger" disabled={Boolean(target) || removing}
              onClick={() => showEditor({ kind: "root" })}>
              <span className="comment-compose-trigger__text">写评论</span>
              <span className="comment-compose-trigger__icon" aria-hidden="true">
                <ArrowUp size={18} />
              </span>
            </button>
          </div>
        ) : create.signInRequired ? (
          <div className={`comment-action-bar${target ? " comment-action-bar--inline" : ""}`}>
            <button type="button" className="comment-compose-trigger comment-compose-trigger--signin" onClick={openLogin}>
              <span className="comment-compose-trigger__text">登录后评论</span>
              <span className="comment-compose-trigger__icon" aria-hidden="true">
                <ArrowUp size={18} />
              </span>
            </button>
          </div>
        ) : null}
      </div>
      {!create.allowed && !create.signInRequired ? <p className="muted comment-notice">{create.reason}</p> : null}
      {target ? (
        <div ref={editor}>
          <CommentEditor postId={post.id} communityId={post.community.id} maxLength={maxBodyLength}
            target={target} disabled={!create.allowed} onCancel={() => setTarget(null)} onSaved={saved}
            signal={(controller) => { pending.current = controller; }} />
        </div>
      ) : null}
      {feedback ? <p className="interaction-feedback" role="status">{feedback}</p> : null}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <CommentList postId={post.id} postAuthorId={post.author.id} pollOptions={pollOptions} scoreConfig={scoreConfig} revision={revision} expanded={expanded} disabled={Boolean(target) || removing}
        onToggle={toggle} onReply={openReply} onEdit={openEdit} onRemove={(id) => void remove(id)}
        onAccept={!__MOCK_MODE__ && post.postType === "QA" && viewerId === post.author.id && create.allowed ? (comment) => void accept(comment) : undefined} />
    </section>
  );
}
