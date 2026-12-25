import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Download, X } from "lucide-react";
import type { FileKind } from "@perfectly/contracts";
import "./media-viewer.css";

type PreviewKind = Exclude<FileKind, "FILE">;
const previewLabels = { IMAGE: "图片预览", VIDEO: "视频预览", AUDIO: "音频预览" };

export function MediaViewer({ src, poster, name, fileName, kind, error, downloadError, onRetry, onClose, onDownload, localDownload = true }: {
  src: string; poster: string; name: string; fileName: string; kind: PreviewKind;
  error: string; downloadError?: string; onRetry: () => void; onClose: () => void; onDownload?: () => void; localDownload?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [aspect, setAspect] = useState<number>();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return <dialog ref={dialog} className="channel-media-viewer" aria-label={previewLabels[kind]}
    style={{ "--channel-media-aspect": aspect } as CSSProperties}
    onClose={onClose}
    onCancel={(event) => event.stopPropagation()}
    onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    {!src ? <div className="channel-media-viewer__status">
      {error ? <><span role="alert">{error}</span><button type="button" className="secondary-button" onClick={onRetry}>重试预览</button></>
        : <span role="status">正在读取音频…</span>}
    </div> : kind === "AUDIO" ? <audio controls autoPlay src={src} aria-label={name} /> :
    kind === "VIDEO" ? <video controls autoPlay playsInline src={src} poster={poster || undefined} aria-label={name}
      onLoadedMetadata={({ currentTarget }) => {
        if (currentTarget.videoHeight) setAspect(currentTarget.videoWidth / currentTarget.videoHeight);
      }} /> : <img src={src} alt={name}
      onLoad={({ currentTarget }) => {
        if (currentTarget.naturalHeight) setAspect(currentTarget.naturalWidth / currentTarget.naturalHeight);
      }} />}
    <div className="channel-media-viewer__actions">
      {downloadError && <span role="alert">{downloadError}</span>}
      {onDownload ? <button type="button" className="icon-button" onClick={onDownload} aria-label={"下载 " + fileName}><Download size={21} /></button> : localDownload && kind !== "VIDEO" && src ? <a className="icon-button" href={src} download={fileName} aria-label={`下载 ${fileName}`}
        title="下载原文件"><Download size={21} aria-hidden="true" /></a> : null}
      <button type="button" className="icon-button" aria-label={kind === "IMAGE" ? "关闭大图" : `关闭${previewLabels[kind]}`}
        onClick={() => dialog.current?.close()}><X size={24} aria-hidden="true" /></button>
    </div>
  </dialog>;
}
