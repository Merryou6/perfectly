import { FileAudio, HardDrive, Image, PenTool, Upload, Video, type LucideIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { VoiceRecorder } from "./VoiceRecorder";

export const imageAccept = ".png,.jpg,.jpeg,.gif,.webp";
export const videoAccept = ".mp4,.mov,.m4v,.webm";
const audioAccept = ".mp3,.m4a,.mp4,.wav,.ogg,.opus,.webm";
export const mediaAccept = [imageAccept, videoAccept, audioAccept].join(",");

export function AttachmentInput({ label, icon: Icon = Upload, accept, disabled, multiple = true, onFiles }: {
  label: string; icon?: LucideIcon; accept?: string;
  disabled?: boolean; multiple?: boolean; onFiles: (files: File[]) => void;
}) {
  return <label className="attachment-picker" data-disabled={disabled || undefined}>
    <Icon size={17} aria-hidden={true} />
    <span>{label}</span>
    <input type="file" aria-label={label} accept={accept} multiple={multiple} disabled={disabled}
      onChange={({ currentTarget }) => {
        const files = Array.from(currentTarget.files ?? []);
        currentTarget.value = "";
        if (files.length) onFiles(files);
      }} />
  </label>;
}

export function AttachmentToolbar({ disabled, onMedia, drive, onCloud, doodle }: {
  disabled: boolean; onMedia: (files: File[]) => void; drive?: ReactNode; onCloud?: (files: File[]) => void; doodle?: ReactNode;
}) {
  const [panel, setPanel] = useState<"audio" | "cloud" | null>(null);
  const [doodleOpen, setDoodleOpen] = useState(false);
  const audioId = useId();
  const cloudId = useId();
  const doodleId = useId();
  const toggle = (value: typeof panel) => setPanel((current) => current === value ? null : value);
  return <div className="attachment-toolbar">
    <div className="attachment-toolbar__row" role="group" aria-label="添加附件">
      <AttachmentInput label="图片" icon={Image} accept={imageAccept} disabled={disabled} onFiles={onMedia} />
      <AttachmentInput label="视频" icon={Video} accept={videoAccept} disabled={disabled} onFiles={onMedia} />
      <button type="button" className="attachment-picker" disabled={disabled} aria-expanded={panel === "audio"}
        aria-controls={panel === "audio" ? audioId : undefined} onClick={() => toggle("audio")}>
        <FileAudio size={17} aria-hidden="true" /><span>音频</span>
      </button>
      {onCloud ? <button type="button" className="attachment-picker" disabled={disabled} aria-expanded={panel === "cloud"}
        aria-controls={panel === "cloud" ? cloudId : undefined} onClick={() => toggle("cloud")}>
        <HardDrive size={17} aria-hidden="true" /><span>云盘文件</span>
      </button> : null}
      {doodle ? <button type="button" className="attachment-picker" disabled={disabled} aria-expanded={doodleOpen} aria-controls={doodleId}
        onClick={() => setDoodleOpen((open) => !open)}>
        <PenTool size={17} aria-hidden="true" /><span>涂鸦</span>
      </button> : null}
    </div>
    {panel === "audio" ? <div id={audioId} className="attachment-toolbar__panel" role="group" aria-label="音频操作">
      <AttachmentInput label="上传音频" icon={FileAudio} accept={audioAccept} disabled={disabled} onFiles={onMedia} />
      <VoiceRecorder compact disabled={disabled} onFile={(file) => onMedia([file])} />
    </div> : null}
    {panel === "cloud" && onCloud ? <div id={cloudId} className="attachment-toolbar__panel" role="group" aria-label="云盘文件操作">
      <p className="attachment-hint">单文件最多 200 MiB。审核通过后，社区成员可下载。移除引用后，文件仍保存在云盘。</p>
      <AttachmentInput label="上传到社区云盘并引用" disabled={disabled} onFiles={onCloud} />
      {drive}
    </div> : null}
    {doodle ? <div id={doodleId} hidden={!doodleOpen}>{doodleOpen ? doodle : null}</div> : null}
  </div>;
}
