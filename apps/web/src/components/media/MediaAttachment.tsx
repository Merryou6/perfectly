import { useEffect, useRef, useState } from "react";
import type { FileSummary, ModerationTargetType } from "@perfectly/contracts";
import { mediaApi, uploadsAvailable } from "@/services/media";
import { moderationApi } from "@/services/moderation";
import { useMediaResource } from "./useMediaResource";
import { DriveFileDownload } from "./DriveFile";
import "./media.css";

interface Props {
  file: FileSummary;
  altText?: string;
  active: boolean;
  onFileChange?: (file: FileSummary) => void;
  moderation?: { type: ModerationTargetType; id: number };
}

export function MediaAttachment({ file, altText, active, onFileChange, moderation }: Props) {
  const [latest, setLatest] = useState(file);
  const [statusError, setStatusError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const update = useRef(onFileChange);
  update.current = onFileChange;
  const videoStatus = latest.video?.status;
  const needsProcessing = videoStatus === "PENDING" || videoStatus === "PROCESSING";

  useEffect(() => {
    if (!active || !uploadsAvailable || !needsProcessing || latest.availability !== "AVAILABLE") return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void (moderation ? moderationApi.file(moderation, file.id, controller.signal) : mediaApi.get(file.id, controller.signal)).then((next) => {
        if (!controller.signal.aborted) {
          setLatest(next);
          update.current?.(next);
        }
      }).catch((err: unknown) => {
        if (!controller.signal.aborted) setStatusError(err instanceof Error ? err.message : "视频状态读取失败");
      });
    }, 600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, latest, needsProcessing, file.id, attempt, moderation?.id, moderation?.type]);

  useEffect(() => {
    setLatest(file);
    setStatusError("");
  }, [file]);

  if (!active) return null;
  if (latest.source === "DRIVE") return <DriveFileDownload file={latest} />;
  if (latest.availability !== "AVAILABLE") {
    return <p className="media-status" role="status">{latest.availability === "QUARANTINED" ? "附件已隔离" : "附件已删除"}</p>;
  }
  if (needsProcessing) {
    return (
      <div className="media-status" role="status">
        {videoStatus === "PENDING" ? "视频待处理" : "视频处理中"}
        {statusError ? (
          <>
            <p role="alert">{statusError}</p>
            <button className="text-button" type="button" onClick={() => { setStatusError(""); setAttempt((value) => value + 1); }}>
              重试视频状态
            </button>
          </>
        ) : null}
      </div>
    );
  }
  if (videoStatus === "FAILED") {
    return <p className="media-status" role="alert">视频处理失败{latest.video?.error ? `，${latest.video.error}` : ""}</p>;
  }
  if (latest.kind === "VIDEO" && videoStatus !== "READY") {
    return <p className="media-status" role="status">视频暂不可播放</p>;
  }
  return <MediaContent file={latest} altText={altText} moderation={moderation} />;
}

function MediaContent({ file, altText, moderation }: Pick<Props, "file" | "altText" | "moderation">) {
  const [attempt, setAttempt] = useState(0);
  const [decodeError, setDecodeError] = useState(false);
  const [zoom, setZoom] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const isVideo = file.kind === "VIDEO";
  const isImage = file.kind === "IMAGE";
  const isAudio = file.kind === "AUDIO";
  const content = useMediaResource(file.id, "original", isImage || isVideo || isAudio, attempt, false, moderation);
  const poster = useMediaResource(file.id, "poster", Boolean(isVideo && file.video?.hasPoster), attempt, false, moderation);
  const label = altText || file.name;

  useEffect(() => {
    if (zoom && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [zoom]);

  useEffect(() => {
    const player = video.current;
    return () => {
      if (player && !player.paused) player.pause();
    };
  }, [content?.url]);

  if (!isImage && !isVideo && !isAudio) return <p className="media-status">{file.name}</p>;
  if (!uploadsAvailable) return <p className="media-status">附件暂不可读取</p>;
  if (content?.error || decodeError) {
    return (
      <div className="media-status" role="alert">
        <p>{content?.error || (isVideo ? "视频无法播放" : isAudio ? "音频无法播放" : "图片无法显示")}</p>
        <button className="text-button" type="button" onClick={() => {
          setDecodeError(false);
          setZoom(false);
          setAttempt((value) => value + 1);
        }}>重试媒体</button>
      </div>
    );
  }
  if (!content?.url) return <p className="media-status" role="status">正在读取媒体</p>;

  if (isVideo) {
    return (
      <video ref={video} className="attachment-video" aria-label={file.name} controls playsInline
        preload="metadata" poster={poster?.url} src={content.url} onError={() => setDecodeError(true)} />
    );
  }
  if (isAudio) return <audio className="attachment-audio" controls preload="metadata" src={content.url} aria-label={file.name} onError={() => setDecodeError(true)} />;
  return (
    <>
      <button type="button" className="attachment-image-button" aria-label={`查看大图 ${label}`} onClick={() => setZoom(true)}>
        <img src={content.url} alt={label} onError={() => setDecodeError(true)} />
      </button>
      {zoom ? (
        <dialog ref={dialog} className="media-dialog" aria-label="图片预览" onClose={() => setZoom(false)}>
          <button type="button" className="secondary-button" onClick={() => dialog.current?.close()}>关闭大图</button>
          <img src={content.url} alt={label} />
        </dialog>
      ) : null}
    </>
  );
}
