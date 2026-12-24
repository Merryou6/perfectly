import { useEffect, useRef, useState } from "react";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { driveWorkspace, uploadWorkspaceFile, workspaceUploadState } from "@/services/drive-workspace";
import { formatFileSize } from "@/utils/file-size";
import { ApiError } from "@/services/transport";

type UploadStatus = "queued" | "sending" | "processing" | "published" | "pending" | "failed" | "cancelled";
export interface DriveUploadTask {
  key: number;
  file: File;
  folderId: string;
  folderName: string;
  percent: number;
  status: UploadStatus;
  fileId?: string;
  uploadId: string;
  error?: string;
}

function newUploadId() {
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();
    const stop = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", stop); resolve(); }, 1000);
    signal.addEventListener("abort", stop, { once: true });
  });
}

export function useDriveUploads(communityId: number, changed: () => void) {
  const [jobs, setJobs] = useState<DriveUploadTask[]>([]);
  const nextId = useRef(0);
  const operations = useRef(new Map<number, AbortController>());
  const sending = useRef(false);
  const notify = useRef(changed);
  notify.current = changed;

  useEffect(() => () => {
    for (const operation of operations.current.values()) operation.abort();
  }, []);

  const update = (key: number, fields: Partial<DriveUploadTask>) => setJobs(current => current.map(item => item.key === key ? { ...item, ...fields } : item));

  useEffect(() => {
    if (sending.current || operations.current.size >= 3) return;
    const job = jobs.find(item => item.status === "queued" && !operations.current.has(item.key));
    if (!job) return;
    const controller = new AbortController();
    const { signal } = controller;
    operations.current.set(job.key, controller);
    let transmitting = !job.fileId;
    sending.current = transmitting;
    update(job.key, { status: sending.current ? "sending" : "processing", error: undefined });
    void (async () => {
      try {
        let known = job.fileId;
        if (!known && !__MOCK_MODE__) {
          try { await workspaceUploadState(job.uploadId, signal); known = job.uploadId; }
          catch (error) { if (!(error instanceof ApiError) || error.statusCode !== 404) throw error; }
        }
        if (!known) {
          const { quota } = await driveWorkspace.list(communityId, { folderId: job.folderId, pageSize: 1 }, signal);
          const remaining = Math.max(0, quota.maxBytes - quota.usedBytes);
          if (job.file.size > remaining) throw new Error(`剩余${formatFileSize(remaining)}，需要${formatFileSize(job.file.size)}`);
        }
        const transmit = async () => {
          for (let attempt = 0; ; attempt += 1) {
            try {
              return await uploadWorkspaceFile(communityId, job.folderId, job.file, job.uploadId, signal, percent => update(job.key, { percent }));
            } catch (error) {
              if (!(error instanceof ApiError) || ![429, 503].includes(error.statusCode) || attempt >= 2) throw error;
              await pause(signal);
            }
          }
        };
        let file = known ? { id: known, ...await workspaceUploadState(known, signal) } : await transmit();
        if (transmitting) sending.current = false;
        transmitting = false;
        update(job.key, { fileId: file.id, status: "processing", percent: 100 });
        const deadline = Date.now() + 240_000;
        while (file.status === "PROCESSING" && Date.now() < deadline) {
          await pause(signal);
          file = { id: file.id, ...await workspaceUploadState(file.id, signal) };
        }
        if (file.status !== "READY" || file.reviewStatus === "HIDDEN" || file.reviewStatus === "REJECTED") {
          if (file.status === "FAILED") update(job.key, { fileId: undefined, uploadId: newUploadId() });
          throw new Error(file.error || "文件处理失败或审核未通过");
        }
        update(job.key, { status: file.reviewStatus === "PENDING" ? "pending" : "published", percent: 100 });
      } catch (error) {
        update(job.key, { status: signal.aborted ? "cancelled" : "failed", error: signal.aborted ? undefined :
          error instanceof Error ? error.message : "上传失败" });
      } finally {
        if (transmitting) sending.current = false;
        operations.current.delete(job.key);
        notify.current();
        setJobs(current => [...current]);
      }
    })();
  }, [jobs, communityId]);

  return {
    jobs,
    add: (files: File[], folderId: string, folderName: string) => setJobs(current => [...current, ...files.map((file): DriveUploadTask => {
      const error = !file.size ? "请选择非空文件" : file.size > uploadPolicy.maxUploadBytes ? "单文件最多200 MiB" : undefined;
      return { key: ++nextId.current, uploadId: newUploadId(), status: error ? "failed" : "queued", error, file, folderId, folderName, percent: 0 };
    })]),
    cancel: (key: number) => { operations.current.get(key)?.abort(); update(key, { status: "cancelled" }); },
    retry: (key: number) => update(key, { status: "queued", percent: 0, error: undefined }),
    clear: () => setJobs(current => current.filter(({ status }) => ["queued", "sending", "processing"].includes(status))),
  };
}
