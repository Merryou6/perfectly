import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Comment, CommentWriteResult } from "@perfectly/contracts";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { DriveFilePicker } from "@/components/media/DriveFile";
import { useUploads } from "@/components/media/useUploads";
import { interactionsApi } from "@/services/api";
import { characterCount } from "@/utils/account";
import { isReadyAttachment } from "@/utils/attachments";

export type CommentTarget = { kind: "root" } | { kind: "reply" | "edit"; comment: Comment };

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
    : target.kind === "edit" ? "编辑评论" : "发表评论";
  const length = characterCount(text);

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
        }, controller.signal);
      onSaved(result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "评论保存失败");
    } finally {
      signal(null);
      submitting.current = false;
      if (!controller.signal.aborted) setSaving(false);
    }
  };

  return (
    <form className="comment-editor" onSubmit={(event) => void submit(event)}>
      <label className="field-label" htmlFor={inputId}>{inputLabel}</label>
      <textarea id={inputId} className="text-area comment-editor__textarea" rows={3} value={text} disabled={saving || disabled}
        onChange={(event) => setText(event.target.value)} />
      <p className="muted comment-length">{length} / {maxLength} 字</p>
      {__MOCK_MODE__ ? <>
        <AttachmentEditor uploads={uploads} disabled={saving || disabled} enableVoice enableDoodle />
        <DriveFilePicker communityId={communityId} disabled={saving || disabled} onSelect={uploads.addReference} />
      </> : <LiveAttachmentEditor enableTools media={liveMedia} disabled={saving || disabled} />}
      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="interaction-actions comment-editor__actions">
        <button type="button" className="secondary-button" disabled={saving} onClick={onCancel}>取消</button>
        <button type="submit" className="primary-button" disabled={saving || disabled || uploads.uploading || Boolean(liveMedia.phase)}>
          {saving ? "正在保存" : existing ? "保存评论" : target.kind === "reply" ? "发布回复" : "发布评论"}
        </button>
      </div>
    </form>
  );
}
