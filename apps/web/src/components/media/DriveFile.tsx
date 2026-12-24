import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import type { FileSummary } from "@perfectly/contracts";
import { downloadDriveFile } from "@/services/drive";
import { fileSummary } from "@/services/drive-workspace";
import { ApiError } from "@/services/transport";
import { isReadyAttachment } from "@/utils/attachments";
import { formatFileSize } from "@/utils/file-size";
import { DrivePicker } from "./DrivePicker";

const kinds = { FILE: "文件", IMAGE: "图片", VIDEO: "视频", AUDIO: "音频" };

export { formatFileSize };

export function DriveFileDownload({ file, disabled = false }: { file: FileSummary; disabled?: boolean }) {
  const request = useRef<AbortController>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  const download = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      await downloadDriveFile(file, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) return;
      setUnavailable(err instanceof ApiError && [403, 404].includes(err.statusCode));
      setError(err instanceof Error ? err.message : "下载失败");
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  };
  return <div className="media-status drive-file-card">
    <div className="drive-file-card__meta">
      <strong>{file.name}</strong>
      <p>{kinds[file.kind]} · {formatFileSize(file.size)}</p>
    </div>
    {isReadyAttachment(file) && !unavailable
      ? <button type="button" className="secondary-button drive-file-card__btn" disabled={disabled || pending} onClick={() => void download()}>
          <Download size={15} aria-hidden="true" />
          {pending ? "正在下载" : error ? "重试下载" : "下载"}
        </button>
      : <p role="status">{file.reviewStatus === "PENDING" ? "待审核" : "云盘文件不可用"}</p>}
    {error ? <p role="alert">{error}</p> : null}
  </div>;
}

export function DriveFilePicker({ communityId, disabled, remaining, excluded, onConfirm }: {
  communityId: number; disabled: boolean; remaining: number; excluded: string[]; onConfirm: (files: FileSummary[]) => void;
}) {
  return <DrivePicker communityId={communityId} disabled={disabled} remaining={remaining} excluded={excluded}
    onConfirm={files => onConfirm(files.map(file => fileSummary(file, communityId)))} />;
}
