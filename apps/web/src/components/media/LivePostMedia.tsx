import { useEffect, useRef, useState } from "react";
import { Paperclip } from "lucide-react";
import type { ContentAttachment, PageResult, UploadedFile } from "@perfectly/contracts";
import { request } from "@/services/request";
import { getSessionToken } from "@/services/session-storage";
import { mediaUrl } from "@/services/live-post-contract";
import { DoodleEditor } from "./DoodleEditor";
import { VoiceRecorder } from "./VoiceRecorder";
import "./media.css";

const maxBytes = 64 * 1024 * 1024;
const accept = ".png,.jpg,.jpeg,.gif,.webp,.mp4,.mov,.m4v,.m4a,.webm,.mp3,.wav,.ogg,.opus";
const validExtension = /\.(png|jpe?g|gif|webp|mp4|mov|m4v|m4a|webm|mp3|wav|ogg|opus)$/i;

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
  const [error, setError] = useState("");
  const operation = useRef<AbortController>();
  const previewUrls = useRef<Map<string, string>>(new Map());
  const cloud = purpose === "CLOUD";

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

  const upload = async (inputs: File[], doodle?: { reusable: boolean; originalId?: string }) => {
    if (!communityId || operation.current || !inputs.length) return;
    const maxFiles = purpose === "COMMENT" || purpose === "CHANNEL" ? 20 : 100;
    if (files.length + inputs.length > maxFiles) { setError(`最多 ${maxFiles} 个附件`); return; }
    const invalid = inputs.find((file) => !file.size || file.size > maxBytes || !(validExtension.test(file.name) || ((purpose === "CLOUD" || purpose === "CHANNEL") && /\.(pdf|zip)$/i.test(file.name))));
    if (invalid) { setError(`${invalid.name}：请选择支持的非空图片、音频或视频（不超过 64 MB）`); return; }
    const controller = new AbortController();
    const { signal } = controller;
    operation.current = controller;
    const token = getSessionToken();
    const checkSession = () => {
      if (!token || getSessionToken() !== token) throw new Error("登录状态已变化，请重新选择附件");
    };
    setError("");
    const failures: string[] = [];
    try {
      for (const input of inputs) {
        if (signal.aborted) break;
        try {
          checkSession();
          setPhase("upload");
          const data = new FormData();
          data.set("file", input);
          data.set("purpose", purpose);
          data.set("communityId", String(communityId));
          if (doodle) {
            data.set("doodle", "true");
            data.set("reusable", String(doodle.reusable));
            if (doodle.originalId) data.set("originalId", doodle.originalId);
          }
          let file = await request<UploadedFile>({ path: "/files", method: "POST", data, auth: true, signal });
          const deadline = Date.now() + 120000;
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
            if (!cloud && (file.kind === "IMAGE" || file.kind === "AUDIO" || file.kind === "VIDEO")) {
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

  return { files, setFiles, previews, phase, error, upload, clear, communityId, cloud, channel: purpose === "CHANNEL", remove };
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

  if (!src) return compact ? null : <p className="muted">{file.name} · 暂不可查看</p>;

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

  return compact ? null : <a href={src}>{file.name}</a>;
}

export function LiveAttachment({ file }: { file: ContentAttachment }) {
  return <LiveMediaPreview file={file} src={mediaUrl(__API_BASE__, file)} />;
}

export function LiveAttachmentEditor({ media, disabled, enableTools = false, voiceOpen, doodleOpen }: {
  media: ReturnType<typeof useLivePostMedia>; disabled: boolean; enableTools?: boolean; voiceOpen?: boolean; doodleOpen?: boolean;
}) {
  const toolsDisabled = disabled || media.phase !== null;
  const showVoice = enableTools && (voiceOpen ?? true);
  const showDoodle = enableTools && (doodleOpen ?? true);
  const doodleEditor = (
    <DoodleEditor<string> disabled={toolsDisabled}
      source={{
        list: (signal) => request<PageResult<UploadedFile>>({ path: `/files/reusable-doodles?communityId=${media.communityId}&pageSize=50`, signal }).then(({ items }) => items),
        content: async (id, signal) => {
          const response = await fetch(`${__API_BASE__}/files/${encodeURIComponent(id)}/content`, { signal });
          if (!response.ok) throw new Error("该涂鸦已不可用");
          return response.blob();
        },
      }}
      onFile={(file, doodle) => { if (!toolsDisabled) void media.upload([file], doodle); }} />
  );
  return <section className="attachment-editor" aria-label="附件与媒体">
    <div className="attachment-picker-row">
      <label className="attachment-picker">
        <Paperclip size={16} aria-hidden="true" />
        <span>{media.cloud ? "上传云盘文件" : "添加图片、音频或视频"}</span>
        <input type="file" aria-label={media.cloud ? "上传云盘文件" : "添加附件"} multiple accept={media.cloud || media.channel ? `${accept},.pdf,.zip` : accept} disabled={disabled || media.phase !== null}
          onChange={(event) => {
            const inputs = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void media.upload(inputs);
          }} />
      </label>
      <p className="account-field-hint attachment-hint">{media.cloud ? "每个文件最多 64 MB。处理与审核通过后在云盘公开。" : media.channel ? "每个文件最多 64 MB。上传并处理完成后可随消息发送。" : "每个文件最多 64 MB，音频最长 5 分钟。处理完成后可随帖发布。"}</p>
    </div>
    {media.phase ? <p className="media-status" role="status">{media.phase === "upload" ? "正在上传…" : "正在处理媒体…"}</p> : null}
    {media.error ? <p className="form-error" role="alert">{media.error}</p> : null}
    {media.files.length ? <ol className="attachment-items">
      {media.files.map((file) => <li className="attachment-item" key={file.id}>
        <div className="attachment-item__heading"><strong className="attachment-item__name">{file.name}</strong>
          {media.cloud ? <small className="attachment-item__status">{(file as UploadedFile).reviewStatus === "PENDING" ? "待审核" : "上传成功"}</small>
            : <button type="button" className="secondary-button attachment-action-btn attachment-action-btn--remove" disabled={disabled || media.phase !== null}
              onClick={() => media.remove(file.id)} aria-label={`移除 ${file.name}`}>移除</button>}
        </div>
        {!media.cloud ? <LiveMediaPreview file={file} src={media.previews[file.id] ?? mediaUrl(__API_BASE__, file)} compact /> : null}
      </li>)}
    </ol> : null}
    {enableTools && (showVoice || showDoodle) ? <div key={media.communityId} className="live-media-tools">
      {showVoice ? <VoiceRecorder disabled={toolsDisabled} onFile={(file) => { if (!toolsDisabled) void media.upload([file]); }} /> : null}
      {showDoodle ? (doodleOpen === undefined ? <details><summary>创建或复用涂鸦</summary>{doodleEditor}</details> : doodleEditor) : null}
    </div> : null}
  </section>;
}
