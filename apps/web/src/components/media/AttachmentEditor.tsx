import { MediaAttachment } from "./MediaAttachment";
import { MockDoodleEditor } from "./DoodleEditor";
import { VoiceRecorder } from "./VoiceRecorder";
import { uploadsAvailable } from "@/services/media";
import type { useUploads } from "./useUploads";
import "./media.css";

interface Props {
  uploads: ReturnType<typeof useUploads>;
  single?: boolean;
  disabled?: boolean;
  label?: string;
  enableVoice?: boolean;
  enableDoodle?: boolean;
  uploadOnly?: boolean;
}

export function AttachmentEditor({ uploads, single = false, disabled = false, label, enableVoice = false, enableDoodle = false, uploadOnly = false }: Props) {
  if (!uploadsAvailable) return null;
  const pickerLabel = label ?? (single ? "选择头像图片" : "选择附件");
  const onChoose = (input: HTMLInputElement) => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    uploads.add(files);
  };
  return (
    <div className="attachment-editor">
      <label className="attachment-picker">
        <span>{pickerLabel}</span>
        <input type="file" aria-label={pickerLabel} accept={uploads.policy?.formats.flatMap(({ mimeTypes }) => mimeTypes).join(",")}
          multiple={!single} disabled={disabled || !uploads.policy} onChange={(event) => onChoose(event.currentTarget)} />
      </label>
      {enableVoice && uploads.visible ? <VoiceRecorder disabled={disabled || !uploads.policy || uploads.uploading} onFile={(file) => uploads.add([file])} /> : null}
      {enableDoodle && uploads.visible ? <MockDoodleEditor disabled={disabled || !uploads.policy || uploads.uploading} onFile={(file, doodle) => uploads.add([file], doodle)} /> : null}
      {uploads.policy ? (
        <p className="account-field-hint">
          {uploads.policy.formats.map(({ mimeTypes, maxBytes }) =>
            `${mimeTypes.map((mime) => mime.split("/")[1].toUpperCase()).join(" / ")}${maxBytes ? `（最多 ${maxBytes / 1024 ** 2} MB）` : ""}`,
          ).join("，")}
        </p>
      ) : uploads.policyError ? (
        <div role="alert" className="form-error">
          {uploads.policyError}
          <button type="button" className="text-button" onClick={() => void uploads.loadPolicy()}>重试上传配置</button>
        </div>
      ) : <p role="status" className="media-status">正在读取上传配置</p>}
      {uploads.validationError ? <p className="form-error" role="alert">{uploads.validationError}</p> : null}
      {uploads.items.length ? (
        <ol className="attachment-items" aria-label={single ? label ?? "头像上传" : "附件顺序"}>
          {uploads.items.map((item, index) => (
            <li key={item.key} className="attachment-item">
              <div className="attachment-item__heading">
                <strong>{item.name}</strong>
                <span className="muted" role="status">
                  {item.phase === "UPLOADING" ? `上传中 ${item.progress}%` : item.phase === "UPLOADED" ? "已上传"
                    : item.phase === "FAILED" ? "上传失败" : "已取消上传"}
                </span>
              </div>
              {item.phase === "UPLOADING" ? <progress max={100} value={item.progress} aria-label={`${item.name} 上传进度`} /> : null}
              {item.error ? <p className="form-error" role="alert">{item.error}</p> : null}
              {item.file && !uploadOnly ? (
                <MediaAttachment key={item.file.id} file={item.file} altText={item.altText} active={uploads.visible}
                  onFileChange={(file) => uploads.setFile(item.key, file)} />
              ) : null}
              {item.file && !item.retained && item.file.availability !== "AVAILABLE" ? (
                <p className="muted">此文件不会随内容保存。</p>
              ) : null}
              {!uploadOnly && !single && (item.file?.kind === "IMAGE" || item.input?.type.startsWith("image/")) ? (
                <label className="field-label">替代文本
                  <input type="text" className="text-input" value={item.altText} maxLength={255} disabled={disabled}
                    onChange={(event) => uploads.setAlt(item.key, event.target.value)} />
                </label>
              ) : null}
              <div className="attachment-actions">
                {item.phase === "UPLOADING" ? (
                  <button type="button" className="secondary-button" onClick={() => uploads.cancel(item.key)}>取消上传</button>
                ) : null}
                {item.phase === "FAILED" || item.phase === "CANCELLED" ? (
                  <button type="button" className="secondary-button" disabled={disabled} onClick={() => uploads.retry(item)}>重试上传</button>
                ) : null}
                {!uploadOnly && !single && uploads.items.length > 1 ? (
                  <>
                    <button type="button" className="secondary-button" disabled={disabled || index === 0}
                      onClick={() => uploads.move(item.key, -1)}>上移</button>
                    <button type="button" className="secondary-button" disabled={disabled || index === uploads.items.length - 1}
                      onClick={() => uploads.move(item.key, 1)}>下移</button>
                  </>
                ) : null}
                <button type="button" className="secondary-button" disabled={disabled} onClick={() => uploads.remove(item.key)}>移除</button>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
