import { Paperclip } from "lucide-react";
import { MediaAttachment } from "./MediaAttachment";
import { MockDoodleEditor } from "./DoodleEditor";
import { VoiceRecorder } from "./VoiceRecorder";
import { uploadsAvailable } from "@/services/media";
import type { useUploads } from "./useUploads";
import { AttachmentToolbar } from "./AttachmentToolbar";
import { DriveFilePicker } from "./DriveFile";
import "./media.css";

interface Props {
  uploads: ReturnType<typeof useUploads>;
  single?: boolean;
  disabled?: boolean;
  label?: string;
  enableVoice?: boolean;
  enableDoodle?: boolean;
  voiceOpen?: boolean;
  doodleOpen?: boolean;
  uploadOnly?: boolean;
  part?: "tools" | "items";
  cloudCommunityId?: number;
}

export function AttachmentEditor({ uploads, single = false, disabled = false, label, enableVoice = false, enableDoodle = false, voiceOpen, doodleOpen, uploadOnly = false, part, cloudCommunityId }: Props) {
  if (!uploadsAvailable) return null;
  const pickerLabel = label ?? (single ? "选择头像图片" : "选择附件");
  const showVoice = enableVoice && uploads.visible && (voiceOpen ?? true);
  const showDoodle = enableDoodle && uploads.visible && (doodleOpen ?? true);
  const doodle = showDoodle ? <MockDoodleEditor disabled={disabled || !uploads.policy || uploads.uploading}
    onFile={(file, metadata) => uploads.add([file], metadata)} /> : null;
  const onChoose = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    uploads.add(files);
  };
  return (
    <div className="attachment-editor">
      {part !== "items" && (cloudCommunityId !== undefined ? <AttachmentToolbar disabled={disabled || !uploads.policy}
        onMedia={uploads.add} onCloud={cloudCommunityId ? (files) => uploads.addCloud(files, cloudCommunityId) : undefined}
        drive={<DriveFilePicker communityId={cloudCommunityId} disabled={disabled || uploads.uploading} remaining={uploads.maxFiles - uploads.items.length}
          excluded={uploads.items.flatMap(item => item.file ? [String(item.file.id)] : [])} onConfirm={uploads.addReferences} />} doodle={doodle}
      /> : <div className="attachment-picker-row">
        <label className="attachment-picker">
          <Paperclip size={16} aria-hidden="true" />
          <span>{pickerLabel}</span>
          <input type="file" aria-label={pickerLabel} accept={uploads.policy?.allowOtherFiles ? undefined : uploads.policy?.formats.flatMap(({ mimeTypes }) => mimeTypes).join(",")}
            multiple={!single} disabled={disabled || !uploads.policy} onChange={(event) => onChoose(event.currentTarget)} />
        </label>
        {uploads.policy?.allowOtherFiles ? <p className="attachment-hint">单文件最多 200 MiB。审核通过后在云盘公开。</p> : uploads.policy ? (
          <p className="account-field-hint attachment-hint">
            {uploads.policy.formats.map(({ mimeTypes, maxBytes }) =>
              `${mimeTypes.map((mime) => mime.split("/")[1].toUpperCase()).join(" / ")}${maxBytes ? `（最多 ${maxBytes / 1024 ** 2} MB）` : ""}`,
            ).join("，")}
          </p>
        ) : null}
      </div>)}
      {part !== "items" && (!uploads.policy && uploads.policyError ? (
        <div role="alert" className="form-error">
          {uploads.policyError}
          <button type="button" className="text-button" onClick={() => void uploads.loadPolicy()}>重试上传配置</button>
        </div>
      ) : !uploads.policy ? <p role="status" className="media-status">正在读取上传配置</p> : null)}
      {part !== "tools" && uploads.validationError ? <p className="form-error" role="alert">{uploads.validationError}</p> : null}
      {part !== "tools" && uploads.items.length ? (
        <ol className="attachment-items" aria-label={single ? label ?? "头像上传" : "附件顺序"}>
          {uploads.items.map((item, index) => (
            <li key={item.key} className="attachment-item">
              <div className="attachment-item__heading">
                <strong className="attachment-item__name">{item.name}</strong>
                <span className="attachment-item__status" data-phase={item.phase} role="status">
                  {item.phase === "UPLOADING" ? `上传中 ${item.progress}%` : item.phase === "UPLOADED" ? "已上传"
                    : item.phase === "FAILED" ? "上传失败" : "已取消上传"}
                </span>
              </div>
              {item.phase === "UPLOADING" ? <progress className="attachment-progress" max={100} value={item.progress} aria-label={`${item.name} 上传进度`} /> : null}
              {item.error ? <p className="form-error" role="alert">{item.error}</p> : null}
              {item.file && !uploadOnly ? (
                <div className="attachment-preview">
                  <MediaAttachment key={item.file.id} file={item.file} altText={item.altText} active={uploads.visible}
                    onFileChange={(file) => uploads.setFile(item.key, file)} />
                </div>
              ) : null}
              {item.file && !item.retained && item.file.availability !== "AVAILABLE" ? (
                <p className="muted attachment-note">此文件不会随内容保存。</p>
              ) : null}
              {!uploadOnly && !single && (item.file?.kind === "IMAGE" || item.input?.type.startsWith("image/")) ? (
                <label className="field-label attachment-alt-label">替代文本
                  <input type="text" className="text-input attachment-alt-input" placeholder="补充图片说明" value={item.altText} maxLength={255} disabled={disabled}
                    onChange={(event) => uploads.setAlt(item.key, event.target.value)} />
                </label>
              ) : null}
              <div className="attachment-actions">
                {item.phase === "UPLOADING" ? (
                  <button type="button" className="secondary-button attachment-action-btn" onClick={() => uploads.cancel(item.key)}>取消上传</button>
                ) : null}
                {item.phase === "FAILED" || item.phase === "CANCELLED" ? (
                  <button type="button" className="secondary-button attachment-action-btn" disabled={disabled} onClick={() => uploads.retry(item)}>重试上传</button>
                ) : null}
                {!uploadOnly && !single && uploads.items.length > 1 ? (
                  <>
                    <button type="button" className="secondary-button attachment-action-btn" disabled={disabled || index === 0}
                      onClick={() => uploads.move(item.key, -1)}>上移</button>
                    <button type="button" className="secondary-button attachment-action-btn" disabled={disabled || index === uploads.items.length - 1}
                      onClick={() => uploads.move(item.key, 1)}>下移</button>
                  </>
                ) : null}
                <button type="button" className="secondary-button attachment-action-btn attachment-action-btn--remove" disabled={disabled} onClick={() => uploads.remove(item.key)}>移除</button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {showVoice && cloudCommunityId === undefined ? <VoiceRecorder disabled={disabled || !uploads.policy || uploads.uploading} onFile={(file) => uploads.add([file])} /> : null}
      {cloudCommunityId === undefined ? doodle : null}
    </div>
  );
}
