import { useEffect, useRef, useState } from "react";
import { Download, File, FileAudio, FileSpreadsheet, FileText, Play } from "lucide-react";
import type { ContentAttachment, FileSummary } from "@perfectly/contracts";
import { MediaViewer } from "@/components/media/MediaViewer";
import { formatFileSize } from "@/components/media/DriveFile";
import { readDriveFile, saveFileDownload } from "@/services/drive";
import { downloadWorkspaceFile } from "@/services/drive-workspace";
import { mediaApi } from "@/services/media";
import { getRequestToken, request } from "@/services/request";
import { getSessionKey } from "@/services/session-storage";
import { isReadyAttachment } from "@/utils/attachments";
import { videoPoster } from "@/utils/video-poster";

type Attachment = ContentAttachment | FileSummary;
type PreviewKind = Exclude<Attachment["kind"], "FILE">;
const previewLabels = { IMAGE: "图片预览", VIDEO: "视频预览", AUDIO: "音频预览" };

async function readAttachment(file: Attachment, path: string | undefined, signal: AbortSignal) {
  if ("availability" in file) {
    if (file.source !== "DRIVE") return mediaApi.content(file.id, "original", signal);
    return file.kind === "FILE" ? readDriveFile(file, signal) : request<Blob>({
      path: "/files/" + file.id + "/content?variant=original&preview=1", auth: true, signal,
    });
  }
  const token = getSessionKey();
  if (!token) throw new Error("请重新登录");
  const accessToken = await getRequestToken();
  if (getSessionKey() !== token) throw new Error("登录已变化，请重新打开频道");
  const response = await fetch(`${__API_BASE__}${path}/files/${encodeURIComponent(file.id)}`, {
    headers: { Authorization: `Bearer ${accessToken}` }, signal,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null) as { message?: string } | null;
    throw new Error(error?.message ?? "无法读取附件，文件可能已删除或权限已变化");
  }
  const blob = await response.blob();
  if (getSessionKey() !== token) throw new Error("登录已变化，请重新打开频道");
  return blob;
}

export function ChannelAttachment({ file, path, altText }: { file: Attachment; path?: string; altText?: string }) {
  const available = "availability" in file ? isReadyAttachment(file) : file.available !== false && Boolean(file.url);
  const name = altText || file.name;
  if (available && file.kind !== "FILE") {
    return <ChannelMedia file={file} path={path} name={name} kind={file.kind} />;
  }
  return <ChannelFileDownload file={file} path={path} available={available} />;
}

function ChannelFileDownload({ file, path, available }: { file: Attachment; path?: string; available: boolean }) {
  const operation = useRef<AbortController>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => operation.current?.abort(), [file.id, path, available]);

  async function download() {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setPending(true);
    setError("");
    try {
      const bytes = await readAttachment(file, path, controller.signal);
      controller.signal.throwIfAborted();
      saveFileDownload(bytes, file.name);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "下载失败");
    } finally {
      operation.current = undefined;
      setPending(false);
    }
  }

  return <div className="channel-message__attachment">
    <ChannelFileCard file={file} available={available} pending={pending} onClick={() => void download()} />
    {error && available ? <p className="form-error" role="alert">{error}</p> : null}
  </div>;
}

function ChannelFileCard({ file, available = true, pending = false, onClick, href }: {
  file: Attachment; available?: boolean; pending?: boolean; onClick?: () => void; href?: string;
}) {
  const audio = file.kind === "AUDIO";
  const Icon = audio ? FileAudio : /\.(xlsx?|csv|ods)$/i.test(file.name) ? FileSpreadsheet
    : /\.(pdf|docx?|txt)$/i.test(file.name) ? FileText : File;
  const ActionIcon = audio ? Play : Download;
  const label = `${audio ? "播放音频" : "下载"} ${file.name}`;
  const content = <>
    <span className="channel-file-card__name">{file.name}</span>
    <span className="channel-file-card__meta">{formatFileSize(file.size)}
      {!available ? file.reviewStatus === "PENDING" ? " · 待审核" : " · 附件不可用" : pending ? " · 正在下载" : ""}</span>
    <span className="channel-file-card__icon" aria-hidden="true">
      <Icon size={27} />
      {available ? <ActionIcon size={14} className="channel-file-card__action" /> : null}
    </span>
  </>;
  return href ? <a className="channel-file-card" href={href} aria-label={label} title={file.name}>{content}</a>
    : <button type="button" className="channel-file-card" disabled={!available || pending} title={file.name}
      aria-label={label} onClick={onClick}>{content}</button>;
}

function ChannelMedia({ file, path, name, kind }: { file: Attachment; path?: string; name: string; kind: PreviewKind }) {
  const container = useRef<HTMLDivElement>(null);
  const [nearby, setNearby] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [src, setSrc] = useState("");
  const [poster, setPoster] = useState("");
  const [error, setError] = useState("");
  const [zoom, setZoom] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const downloading = useRef<AbortController>();
  const shared = "availability" in file ? file.source === "DRIVE" : file.shared;
  const { id } = file;
  const audio = kind === "AUDIO";
  const video = kind === "VIDEO";
  const shouldLoad = audio ? zoom : nearby;
  // Message lists can include many large attachments. Fetch previews near the viewport.
  useEffect(() => {
    const element = container.current;
    if (!element || audio) return;
    if (typeof IntersectionObserver === "undefined") { setNearby(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setNearby(true);
      observer.disconnect();
    }, { rootMargin: "160px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [audio]);

  useEffect(() => {
    if (!shouldLoad) return;
    const controller = new AbortController();
    let url: string | undefined;
    let posterUrl: string | undefined;
    void readAttachment(file, path, controller.signal).then(async (bytes) => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(bytes);
      setSrc(url);
      if (video) {
        // A failed thumbnail should still leave the player available.
        const frame = await videoPoster(bytes, controller.signal).catch(() => undefined);
        if (!frame || controller.signal.aborted) return;
        posterUrl = URL.createObjectURL(frame);
        setPoster(posterUrl);
      }
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "附件读取失败");
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
      if (posterUrl) URL.revokeObjectURL(posterUrl);
    };
  }, [shouldLoad, id, path, attempt, video]);

  const retry = () => { setError(""); setAttempt((value) => value + 1); };
  const close = () => {
    setZoom(false);
    setDownloadError("");
    downloading.current?.abort();
    if (audio) { setSrc(""); setError(""); }
  };
  useEffect(() => () => downloading.current?.abort(), [id]);
  const downloadShared = () => {
    if (downloading.current) return;
    const controller = new AbortController();
    downloading.current = controller;
    const communityId = "availability" in file ? file.driveCommunityId ?? 0 : 0;
    void downloadWorkspaceFile({ ...file, id: String(file.id) }, communityId, controller.signal).catch(error => {
      if (!controller.signal.aborted) setDownloadError(error instanceof Error ? error.message : "下载失败");
    }).finally(() => { downloading.current = undefined; });
  };

  return <div className="channel-message__attachment" ref={container}>
    {audio ? <ChannelFileCard file={file} onClick={() => setZoom(true)} /> : error ? <>
      <p role="alert">{error}</p>
      {src ? <a href={src} download={file.name}>下载 {file.name}</a>
        : <button type="button" className="text-button" onClick={retry}>重试预览</button>}
    </> : !src ? <small className="channel-media-placeholder">{file.name}</small> :
      <button type="button" className={video ? "channel-video-preview" : "channel-image-preview"}
        aria-label={video ? `播放视频 ${name}` : `查看大图 ${name}`} onClick={() => setZoom(true)}>
        {video ? <>
          {poster ? <img src={poster} alt="" /> : null}
          <span className="channel-video-play"><Play size={25} fill="currentColor" aria-hidden="true" /></span>
        </> : <img src={src} alt={name} onError={() => setError("图片无法显示")} />}
      </button>}
    {zoom ? <MediaViewer src={src} poster={poster} name={name} fileName={file.name}
      kind={kind} error={error} downloadError={downloadError} onRetry={retry} onClose={close}
      onDownload={shared ? downloadShared : undefined} localDownload={!shared} /> : null}
  </div>;
}
