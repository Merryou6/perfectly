import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DecorationAssetSource } from "@perfectly/contracts";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { AttachmentInput, imageAccept, videoAccept } from "@/components/media/AttachmentToolbar";
import { decorationApi } from "@/services/decoration";
import { newUploadId } from "@/utils/upload-id";

export type UploadedAsset = Extract<DecorationAssetSource, { fileId: string }> & { name: string };
type UploadState = { file: File; uploadId: string; progress: number; phase: "uploading" | "processing" | "failed" };

export function AssetUpload({ id, imageOnly, mobile, fileId, fileName, apply }: {
  id: number;
  imageOnly?: boolean;
  mobile?: boolean;
  fileId?: string;
  fileName?: string;
  apply: (asset: UploadedAsset) => void;
}) {
  const [error, setError] = useState("");
  const [job, setJob] = useState<UploadState>();
  const active = useRef<AbortController>();
  const onApply = useRef(apply);
  onApply.current = apply;
  useLayoutEffect(() => () => active.current?.abort(), []);
  const busy = job && job.phase !== "failed";
  const accept = imageOnly ? imageAccept : [imageAccept, videoAccept].join(",");
  const label = (mobile ? "上传手机" : "上传") + (imageOnly ? "图片" : "图片或视频");

  const upload = async (file: File, uploadId = newUploadId()) => {
    if (active.current) return;
    const controller = new AbortController();
    const {signal} = controller;
    active.current = controller;
    setError("");
    const state: UploadState = {file, uploadId, progress: 0, phase: "uploading"};
    setJob(state);
    const api = decorationApi(id);
    try {
      let result = await api.uploadAsset(file, uploadId, signal, progress => {
        if (!signal.aborted) setJob({...state, progress});
      });
      const deadline = Date.now() + 240_000;
      if (result.status === "PROCESSING") setJob({...state, phase: "processing"});
      while (result.status === "PROCESSING" && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 850));
        signal.throwIfAborted();
        result = await api.assetStatus(result.id, signal);
      }
      signal.throwIfAborted();
      if (result.status === "FAILED") {
        state.uploadId = newUploadId();
        throw new Error(result.error || "素材处理失败，请重新上传");
      }
      if (result.status !== "READY") throw new Error("素材仍在处理中，请稍后重试");
      if (imageOnly && result.kind !== "IMAGE") throw new Error("请选择图片");
      setJob(undefined);
      // Separate simultaneous completions so each applies to the latest editor document.
      flushSync(() => onApply.current({fileId: result.id, kind: result.kind, name: result.name}));
    } catch (failure) {
      if (!signal.aborted) {
        setJob({...state, phase: "failed"});
        setError(failure instanceof Error ? failure.message : "上传失败");
      }
    } finally {
      if (active.current === controller) active.current = undefined;
    }
  };

  return <div className="dc-fields">
    {fileId && <small role="status">{fileName ? "已选用："+fileName : "已选用自定义素材"}</small>}
    <div className="dc-row">
      <AttachmentInput label={label} accept={accept} multiple={false} disabled={busy} onFiles={([file]) => {
        setJob(undefined);
        const extension = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
        if (!accept.split(",").includes(extension)) {
          setError(imageOnly ? "请选择PNG、JPEG、GIF或WebP图片" : "请选择支持的图片或视频文件");
          return;
        }
        if (!file.size || file.size > uploadPolicy.maxUploadBytes) {
          setError("请选择不超过200 MiB的非空文件");
          return;
        }
        void upload(file);
      }}/>
      {busy && <button type="button" onClick={() => {
        active.current?.abort();
        active.current = undefined;
        setJob(undefined);
      }}>取消上传</button>}
    </div>
    {busy && <small role="status">{job.phase === "processing" ? "正在处理素材…" : "正在上传 " + job.progress + "%"}</small>}
    {error && <small role="alert">{error}</small>}
    {job?.phase === "failed" && <button type="button" onClick={() => void upload(job.file, job.uploadId)}>重试</button>}
  </div>;
}
