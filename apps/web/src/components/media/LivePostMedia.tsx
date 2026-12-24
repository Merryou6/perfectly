import { useEffect, useRef, useState } from "react";
import { Download, File as FileIcon } from "lucide-react";
import type { ContentAttachment, PageResult, UploadedFile } from "@perfectly/contracts";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { request } from "@/services/request";
import { getSessionKey } from "@/services/session-storage";
import { mediaUrl } from "@/services/live-post-contract";
import { communityFileUrl } from "@/services/community-files";
import { useCommunityFileUrl } from "./useCommunityFileUrl";
import { DoodleEditor } from "./DoodleEditor";
import { VoiceRecorder } from "./VoiceRecorder";
import { AttachmentInput, AttachmentToolbar, mediaAccept } from "./AttachmentToolbar";
import { LiveDrivePicker } from "./LiveDrivePicker";
import { formatFileSize } from "./DriveFile";
import "./media.css";

const { maxUploadBytes: MAX_UPLOAD_BYTES } = uploadPolicy;
const mediaExtensions = new Set(mediaAccept.split(","));

function processingPause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const abort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, 1500);
    signal.addEventListener("abort", abort, { once: true });
  });
}

export function useLivePostMedia(communityId: number, purpose: "POST" | "COMMENT" | "CLOUD" | "CHANNEL" = "POST") {
  const [files, setFiles] = useState<ContentAttachment[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<"upload" | "process" | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const operation = useRef<AbortController>();
  const previewUrls = useRef<Map<string, string>>(new Map());
  const cloud = purpose === "CLOUD";
  const maxFiles = purpose === "COMMENT" || purpose === "CHANNEL" ? 20 : 100;

  const revokeAll = () => {
    for (const url of previewUrls.current.values()) URL.revokeObjectURL(url);
    previewUrls.current.clear();
  };

  const revokeUrl = (id: string) => {
    const url = previewUrls.current.get(id);
    if (!url) return;
    URL.revokeObjectURL(url);
    previewUrls.current.delete(id);
    setPreviews((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  };

  const clear = () => {
    operation.current?.abort();
    operation.current = undefined;
    revokeAll();
    setPreviews({});
    setFiles([]);
    setPhase(null);
    setError("");
  };

  useEffect(() => {
    const activeIds = new Set(files.map((file) => file.id));
    const removed: string[] = [];
    for (const [id, url] of previewUrls.current.entries()) {
      if (!activeIds.has(id)) {
        URL.revokeObjectURL(url);
        previewUrls.current.delete(id);
        removed.push(id);
      }
    }
    if (removed.length) {
      setPreviews((current) => {
        if (!removed.some((id) => id in current)) return current;
        const next = { ...current };
        for (const id of removed) delete next[id];
        return next;
      });
    }
  }, [files]);

  useEffect(() => () => {
    operation.current?.abort();
    operation.current = undefined;
    revokeAll();
  }, []);

  const upload = async (inputs: File[], doodle?: { reusable: boolean; originalId?: string }, destination = purpose) => {
    if (!communityId || operation.current || !inputs.length) return;
    if (files.length + inputs.length > maxFiles) { setError(`最多 ${maxFiles} 个附件`); return; }
    const invalidSize = inputs.find((file) => !file.size || file.size > MAX_UPLOAD_BYTES);
    if (invalidSize) { setError(`${invalidSize.name}：请选择非空文件，单文件最多 200 MiB`); return; }
    const invalidType = destination !== "CLOUD" && inputs.find(({ name }) => !mediaExtensions.has(name.match(/\.[^.]+$/)?.[0].toLowerCase() ?? ""));
    if (invalidType) { setError(`${invalidType.name}：直传仅支持图片、音频和视频，其他文件请通过云盘添加`); return; }
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    const token = getSessionKey();
    const checkSession = () => {
      if (!token || getSessionKey() !== token) throw new Error("登录状态已变化，请重新选择附件");
    };
    setError("");
    const failures: string[] = [];
    try {
      for (const input of inputs) {
        if (signal.aborted) break;
        try {
          checkSession();
          setProgress(0);
          setPhase("upload");
          const data = new FormData();
          data.set("file", input);
          data.set("purpose", destination);
          data.set("communityId", String(communityId));
          if (doodle) {
            data.set("doodle", "true");
            data.set("reusable", String(doodle.reusable));
            if (doodle.originalId) data.set("originalId", doodle.originalId);
          }
          let file = await request<UploadedFile>({ path: "/files", method: "POST", data, auth: true, signal, onProgress: setProgress });
          const deadline = Date.now() + 240000;
          while (file.status === "PROCESSING" && Date.now() < deadline) {
            setPhase("process");
            await processingPause(signal);
            checkSession();
            file = await request<UploadedFile>({ path: `/files/${encodeURIComponent(file.id)}`, auth: true, signal });
          }
          checkSession();
          if (file.status !== "READY") throw new Error(file.error || "处理未完成，请重试");
          if (!["PUBLISHED", "PENDING"].includes(file.reviewStatus)) throw new Error("文件未通过审核");
          if (!signal.aborted) {
            if (destination !== "CLOUD" && file.kind !== "FILE") {
              const previous = previewUrls.current.get(file.id);
              if (previous) URL.revokeObjectURL(previous);
              const objectUrl = URL.createObjectURL(input);
              previewUrls.current.set(file.id, objectUrl);
              setPreviews((current) => ({ ...current, [file.id]: objectUrl }));
            }
            setFiles((current) => [...current, file]);
          }
        } catch (err) {
          if (!signal.aborted) failures.push(`${input.name}：${err instanceof Error ? err.message : "上传失败"}`);
        }
      }
      if (!signal.aborted) setError(failures.join("；"));
    } finally {
      if (operation.current === controller) { operation.current = undefined; setPhase(null); }
    }
  };

  const remove = (id: string) => {
    revokeUrl(id);
    setFiles((current) => current.filter((file) => file.id !== id));
  };

  const addReferences = (picked: ContentAttachment[]) => {
    const additions = picked.filter(file => !files.some(item => item.id === file.id));
    if (files.length + additions.length > maxFiles) { setError(`最多 ${maxFiles} 个附件`); return; }
    setFiles(current => [...current, ...additions.filter(file => !current.some(item => item.id === file.id))].slice(0, maxFiles));
  };

  return { files, setFiles, previews, phase, progress, error, upload, addReferences, clear, communityId, cloud, remove, maxFiles };
}

export interface ImagePreviewDialogProps {
  open: boolean;
  src: string;
  alt: string;
  onClose: () => void;
}

export function ImagePreviewDialog({ open, src, alt, onClose }: ImagePreviewDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!open || !src || !element) return;
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
    };
  }, [open, src]);

  if (!open || !src) return null;

  return (
    <dialog
      ref={dialog}
      className="media-dialog media-dialog--interactive"
      aria-label="图片预览"
      onClose={onClose}
      onCancel={(event) => { event.stopPropagation(); }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
    >
      <div className="media-dialog__body">
        <div className="media-dialog__bar">
          {alt ? <span className="media-dialog__caption">{alt}</span> : <span />}
          <button
            type="button"
            className="secondary-button"
            onClick={(event) => {
              event.stopPropagation();
              dialog.current?.close();
            }}
          >
            关闭大图
          </button>
        </div>
        <img src={src} alt={alt} />
      </div>
    </dialog>
  );
}

function LiveMediaPreview({ file, src, compact = false }: { file: ContentAttachment; src: string | null; compact?: boolean }) {
  const [playbackError, setPlaybackError] = useState(false);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    setPlaybackError(false);
    setZoom(false);
  }, [src]);

  if (!src && compact) return null;
  if (!src || file.kind === "FILE") return <div className="media-status drive-file-card">
    <FileIcon size={20} aria-hidden="true" />
    <div className="drive-file-card__meta"><strong>{file.name}</strong><p>{formatFileSize(file.size)}
      {!src ? file.reviewStatus === "PENDING" ? " · 待审核" : " · 附件不可用" : ""}</p></div>
    {src ? <a className="secondary-button drive-file-card__btn" href={src}
      aria-label={`下载 ${file.name}`}><Download size={15} aria-hidden="true" />下载</a> : null}
  </div>;

  if (file.kind === "IMAGE") {
    if (playbackError) {
      return <p className="muted" role="status">无法显示此图片，可尝试<a href={src} download={file.name}>下载原文件</a>。</p>;
    }
    return <>
      <button
        type="button"
        className={compact ? "attachment-image-button attachment-image-button--compact" : "attachment-image-button live-attachment-image-button"}
        aria-label={`查看大图 ${file.name}`}
        onClick={() => setZoom(true)}
      >
        <img
          className={compact ? undefined : "live-post-attachment"}
          src={src}
          alt={file.name}
          loading="lazy"
          onError={() => setPlaybackError(true)}
          onLoad={() => setPlaybackError(false)}
        />
      </button>
      <ImagePreviewDialog open={zoom} src={src} alt={file.name} onClose={() => setZoom(false)} />
    </>;
  }

  if (file.kind === "VIDEO") {
    return <>
      <video
        className={compact ? "attachment-video attachment-video--compact" : "live-post-attachment"}
        src={src}
        aria-label={file.name}
        controls
        playsInline
        preload="metadata"
        onError={() => setPlaybackError(true)}
        onLoadedMetadata={() => setPlaybackError(false)}
      />
      {playbackError ? <p className="muted" role="status">无法播放此视频，可尝试<a href={src} download={file.name}>下载原文件</a>。</p> : null}
    </>;
  }

  if (file.kind === "AUDIO") {
    return <>
      <audio
        className={compact ? "attachment-audio" : "live-post-attachment"}
        src={src}
        aria-label={file.name}
        controls
        preload="metadata"
        onError={() => setPlaybackError(true)}
        onLoadedMetadata={() => setPlaybackError(false)}
      />
      {playbackError ? <p className="muted" role="status">无法播放此语音，可尝试<a href={src} download={file.name}>下载原文件</a>。</p> : null}
    </>;
  }

  return null;
}

export function LiveAttachment({ file }: { file: ContentAttachment }) {
  const route = mediaUrl(__API_BASE__, file);
  const preview = route?.includes("?ticket=") ? route : null;
  const url = useCommunityFileUrl(route && !preview ? file.id : undefined);
  return <LiveMediaPreview file={file} src={preview ?? url} />;
}

function DraftAttachment({ file, preview }: { file: ContentAttachment; preview?: string }) {
  const url = useCommunityFileUrl(!preview && mediaUrl(__API_BASE__, file) ? file.id : undefined);
  return <LiveMediaPreview file={file} src={preview ?? url} compact />;
}

export function LiveAttachmentEditor({ media, disabled, enableTools = false, voiceOpen, doodleOpen, classified = false, part }: {
  media: ReturnType<typeof useLivePostMedia>; disabled: boolean; enableTools?: boolean; voiceOpen?: boolean; doodleOpen?: boolean;
  classified?: boolean; part?: "tools" | "items";
}) {
  const toolsDisabled = disabled || media.phase !== null;
  const showVoice = enableTools && (voiceOpen ?? true);
  const showDoodle = enableTools && (doodleOpen ?? true);
  const doodleEditor = (
    <DoodleEditor<string> disabled={toolsDisabled}
      source={{
        list: (signal) => request<PageResult<UploadedFile>>({ path: `/files/reusable-doodles?communityId=${media.communityId}&pageSize=50`, auth: true, signal }).then(({ items }) => items),
        content: async (id, signal) => {
          const response = await fetch(await communityFileUrl(id, signal), { signal });
          if (!response.ok) throw new Error("该涂鸦已不可用");
          return response.blob();
        },
      }}
      onFile={(file, doodle) => { if (!toolsDisabled) void media.upload([file], doodle); }} />
  );
  const items = <LiveAttachmentItems media={media} disabled={disabled} />;
  if (part === "items") return items;
  return <section className="attachment-editor" aria-label="附件与媒体">
    {classified ? <AttachmentToolbar disabled={toolsDisabled} onMedia={(files) => void media.upload(files)}
      onCloud={(files) => void media.upload(files, undefined, "CLOUD")}
      drive={<LiveDrivePicker communityId={media.communityId} disabled={toolsDisabled} remaining={media.maxFiles - media.files.length}
        excluded={media.files.map(file => file.id)} onConfirm={media.addReferences} />}
      doodle={enableTools ? doodleEditor : null} /> : <>
    <div className="attachment-picker-row">
      <AttachmentInput label={media.cloud ? "上传云盘文件" : "添加附件"} accept={media.cloud ? undefined : mediaAccept}
        disabled={toolsDisabled} onFiles={(files) => void media.upload(files)} />
      <p className="account-field-hint attachment-hint">{media.cloud ? "单文件最多 200 MiB。审核通过后在云盘公开。" : "单文件最多 200 MiB。"}</p>
    </div>
    {enableTools && (showVoice || showDoodle) ? <div key={media.communityId} className="live-media-tools">
      {showVoice ? <VoiceRecorder disabled={toolsDisabled} onFile={(file) => { if (!toolsDisabled) void media.upload([file]); }} /> : null}
      {showDoodle ? (doodleOpen === undefined ? <details><summary>创建或复用涂鸦</summary>{doodleEditor}</details> : doodleEditor) : null}
    </div> : null}
    </>}
    {classified && showVoice && <VoiceRecorder disabled={toolsDisabled} onFile={file => { if (!toolsDisabled) void media.upload([file]); }} />}
    {part !== "tools" ? items : null}
  </section>;
}

function LiveAttachmentItems({ media, disabled }: { media: ReturnType<typeof useLivePostMedia>; disabled: boolean }) {
  return <>
    {media.phase ? <p className="media-status" role="status">{media.phase === "upload" ? `正在上传 ${media.progress}%` : "正在处理附件…"}</p> : null}
    {media.error ? <p className="form-error" role="alert">{media.error}</p> : null}
    {media.files.length ? <ol className="attachment-items">
      {media.files.map((file) => <li className="attachment-item" key={file.id}>
        <div className="attachment-item__heading"><strong className="attachment-item__name">{file.name}</strong>
          {file.reviewStatus === "PENDING" ? <small className="attachment-item__status">待审核</small> : null}
          {media.cloud ? (file.reviewStatus === "PUBLISHED" ? <small className="attachment-item__status">上传成功</small> : null)
            : <button type="button" className="secondary-button attachment-action-btn attachment-action-btn--remove" disabled={disabled || media.phase !== null}
              onClick={() => media.remove(file.id)} aria-label={`移除 ${file.name}`}>移除</button>}
        </div>
        {!media.cloud && file.kind !== "FILE" ? <DraftAttachment file={file} preview={media.previews[file.id]} /> : null}
      </li>)}
    </ol> : null}
  </>;
}
