import { useEffect, useRef, useState } from "react";
import { Download, HardDrive } from "lucide-react";
import type { FileSummary } from "@perfectly/contracts";
import { AdminPager, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { driveApi, driveAvailable, downloadDriveFile } from "@/services/drive";
import { ApiError } from "@/services/transport";
import { isReadyAttachment } from "@/utils/attachments";

const kinds = { FILE: "文件", IMAGE: "图片", VIDEO: "视频", AUDIO: "音频" };

export function formatFileSize(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2
    ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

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

export function DriveFilePicker({ communityId, disabled, onSelect }: {
  communityId: number; disabled: boolean; onSelect: (file: FileSummary) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!driveAvailable) return null;
  return <div className="drive-picker">
    <div className="drive-picker__header">
      <button type="button" className="secondary-button drive-picker__trigger" disabled={disabled} aria-expanded={open} onClick={() => setOpen(!open)}>
        <HardDrive size={17} aria-hidden="true" />
        <span>从社区云盘选择</span>
      </button>
    </div>
    {open ? <div className="drive-picker__panel"><PickerResults communityId={communityId} disabled={disabled} onSelect={(file) => { onSelect(file); setOpen(false); }} /></div> : null}
  </div>;
}

function PickerResults({ communityId, disabled, onSelect }: Parameters<typeof DriveFilePicker>[0]) {
  const [page, setPage] = useState(1);
  const list = useAdminRead((signal) => driveApi.list(communityId, { page, reference: 1 }, signal), [communityId, page]);
  return <AdminRead result={list}>{(data) => data.items.length ? <>
    <ul className="drive-picker__list" aria-label="可引用云盘文件">{data.items.map((file) => <li key={file.id} className="drive-picker__item">
      <button type="button" className="text-button drive-picker__link" disabled={disabled} onClick={() => onSelect(file)}>引用 {file.name}</button>
    </li>)}</ul>
    {data.total > data.pageSize ? <AdminPager result={data} onPage={setPage} /> : null}
  </> : <p className="drive-picker__empty" role="status">当前社区没有可引用的文件</p>}</AdminRead>;
}
