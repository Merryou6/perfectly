import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Comment, CommentPrediction, CommentWriteResult, InteractionPermission, ScoreValue } from "@perfectly/contracts";
import { SquarePen } from "lucide-react";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import { useDraftGuard } from "@/components/useDraftGuard";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { DriveFilePicker } from "@/components/media/DriveFile";
import { useUploads } from "@/components/media/useUploads";
import { interactionsApi } from "@/services/api";
import { characterCount } from "@/utils/account";
import { isReadyAttachment } from "@/utils/attachments";

export type CommentTarget = { kind: "root" } | { kind: "reply" | "edit"; comment: Comment }
  | { kind: "score"; label: string; score: ScoreValue }
  | { kind: "prediction"; option: CommentPrediction };

export interface AttachedCommentContext {
  communityId: number;
  maxLength: number;
  permission: InteractionPermission;
}

interface Props {
  postId: number;
  communityId: number;
  maxLength: number;
  target: CommentTarget;
  disabled: boolean;
  onCancel: () => void;
  onSaved: (result: CommentWriteResult) => void;
  signal: (controller: AbortController | null) => void;
}

export function CommentEditor({ postId, communityId, target, maxLength, disabled, onCancel, onSaved, signal }: Props) {
  const existing = target.kind === "edit" ? target.comment : undefined;
  const inputId = useId();
  const [text, setText] = useState(existing?.body ?? "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const submitting = useRef(false);
  const uploads = useUploads("COMMENT", false, communityId, existing?.attachments);
  const liveMedia = useLivePostMedia(communityId, "COMMENT");
  useEffect(() => { if (!__MOCK_MODE__ && existing?.liveAttachments) liveMedia.setFiles(existing.liveAttachments); }, [existing?.id]);
  const inputLabel = target.kind === "reply" ? `回复 ${target.comment.author?.displayName ?? "此评论"}`
    : target.kind === "edit" ? "编辑评论" : target.kind === "score" ? `评论 ${target.label}`
    : target.kind === "prediction" ? `附带竞猜选项：${target.option.label}` : "发表评论";
  const length = characterCount(text);
  const form = useRef<HTMLFormElement>(null);
  const dirty = !saving && (text !== (existing?.body ?? "") || Boolean(liveMedia.phase) ||
    liveMedia.files.map((file) => file.id).join() !== (existing?.liveAttachments ?? []).map((file) => file.id).join() ||
    uploads.items.length !== (existing?.attachments.length ?? 0) || uploads.items.some(({ file, altText }, i) =>
      file?.id !== existing?.attachments[i]?.fileId || altText !== (existing?.attachments[i]?.altText ?? "")));
  const leave = useDraftGuard(dirty, "评论");

  useEffect(() => {
    const detail = form.current?.closest<HTMLElement>(".detail-page");
    if (!dirty || !detail) return;
    const guard = (event: MouseEvent) => {
      const button = event.target instanceof Element && event.target.closest<HTMLButtonElement>("button[data-leave-post]");
      if (!button) return;
      event.stopPropagation();
      event.preventDefault();
      void leave(() => {
        detail.removeEventListener("click", guard, true);
        button.click();
      });
    };
    detail.addEventListener("click", guard, true);
    return () => detail.removeEventListener("click", guard, true);
  }, [dirty, leave]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current || disabled || uploads.uploading || liveMedia.phase) return;
    const body = text.trim() || null;
    if (length > maxLength) {
      setError(`评论正文最多 ${maxLength} 字`);
      return;
    }
    if (uploads.items.some(({ file }) => !file || !isReadyAttachment(file))) {
      setError("请重试或移除未就绪的附件");
      return;
    }
    if (body === null && !(__MOCK_MODE__ ? uploads.hasReadyAttachment : liveMedia.files.length)) {
      setError("请填写正文或添加至少一个已就绪的附件");
      return;
    }
    const controller = new AbortController();
    submitting.current = true;
    setSaving(true);
    setError("");
    signal(controller);
    const content = { body, attachments: uploads.references, ...(__MOCK_MODE__ ? {} : { fileIds: liveMedia.files.map(({ id }) => id) }) };
    try {
      const result = existing ? await interactionsApi.update(existing.id, content, controller.signal)
        : await interactionsApi.create(postId, {
          ...content, parentId: target.kind === "reply" ? target.comment.id : null,
          ...(target.kind === "score" ? { score: target.score } : {}),
          ...(target.kind === "prediction" ? { predictionOptionId: target.option.optionId } : {}),
        }, controller.signal);
      if (!controller.signal.aborted) onSaved(result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "评论保存失败");
    } finally {
      signal(null);
      submitting.current = false;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

  return (
    <form ref={form} className="comment-editor" onSubmit={(event) => void submit(event)}>
      <label className="field-label" htmlFor={inputId}>{inputLabel}</label>
      <textarea id={inputId} className="text-area comment-editor__textarea" rows={3} value={text} disabled={saving || disabled}
        autoFocus={target.kind === "score" || target.kind === "prediction"}
        onChange={(event) => setText(event.target.value)} />
      <p className="muted comment-length">{length} / {maxLength} 字</p>
      {__MOCK_MODE__ ? <>
        <AttachmentEditor uploads={uploads} disabled={saving || disabled} enableVoice enableDoodle />
        <DriveFilePicker communityId={communityId} disabled={saving || disabled || uploads.uploading} remaining={uploads.maxFiles - uploads.items.length}
          excluded={uploads.items.flatMap(item => item.file ? [String(item.file.id)] : [])} onConfirm={uploads.addReferences} />
      </> : <LiveAttachmentEditor classified enableTools media={liveMedia} disabled={saving || disabled} />}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="interaction-actions comment-editor__actions">
        <button type="button" className="secondary-button" disabled={saving} onClick={() => void leave(onCancel)}>取消</button>
        <button type="submit" className="primary-button" disabled={saving || disabled || uploads.uploading || Boolean(liveMedia.phase)}>
          {saving ? "正在保存" : existing ? "保存评论" : target.kind === "reply" ? "发布回复" : "发布评论"}
        </button>
      </div>
    </form>
  );
}

export function PredictionComment({ postId, option, context, onSaved }: {
  postId: number; option: CommentPrediction; context: AttachedCommentContext; onSaved: Props["onSaved"];
}) {
  const [editing, setEditing] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  return <div className="prediction-comment">
    {editing ? <CommentEditor postId={postId} communityId={context.communityId} maxLength={context.maxLength}
      target={{ kind: "prediction", option }} disabled={!context.permission.allowed} onCancel={() => setEditing(false)}
      signal={(controller) => { pending.current = controller; }} onSaved={(result) => {
        setEditing(false);
        onSaved(result);
      }} /> : <button type="button" className="comment-compose-trigger" onClick={() => setEditing(true)}>
      <span className="comment-compose-trigger__text">写一条附带竞猜选项的评论</span>
      <span className="comment-compose-trigger__icon" aria-hidden="true"><SquarePen size={16} /></span>
    </button>}
  </div>;
}
