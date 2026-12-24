import { useEffect, useRef, useState } from "react";
import { useDidHide, useDidShow } from "@tarojs/taro";
import type { FileSummary, PostAttachment, PostAttachmentInput, UploadPolicy, UploadPurpose } from "@perfectly/contracts";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { mediaApi, uploadsAvailable } from "@/services/media";
import { useAuthStore } from "@/store/auth";
import { canSubmitAttachment } from "@/utils/attachments";

const { maxUploadBytes: MAX_UPLOAD_BYTES } = uploadPolicy;
interface UploadEntry {
  key: number;
  name: string;
  input?: File;
  altText: string;
  phase: "UPLOADING" | "UPLOADED" | "FAILED" | "CANCELLED";
  progress: number;
  file?: FileSummary;
  error?: string;
  retained?: boolean;
  doodle?: FileSummary["doodle"];
  destination?: "DRIVE";
  destinationCommunityId?: number;
}

export function useUploads(purpose: UploadPurpose, single = false, communityId?: number, initialAttachments: PostAttachment[] = []) {
  const maxFiles = single ? 1 : purpose === "COMMENT" || purpose === "CHANNEL" ? 20 : 100;
  const [items, setItems] = useState<UploadEntry[]>([]);
  const [policy, setPolicy] = useState<UploadPolicy | null>(null);
  const [policyError, setPolicyError] = useState("");
  const [validationError, setValidationError] = useState("");
  const [visible, setVisible] = useState(true);
  const nextKey = useRef(0);
  const controllers = useRef(new Map<number, AbortController>());
  const policyRequest = useRef<AbortController | null>(null);
  const userId = useAuthStore((state) => state.user?.id);

  const change = (key: number, fields: Partial<UploadEntry>) => {
    setItems((current) => current.map((item) => item.key === key ? { ...item, ...fields } : item));
  };

  const cancel = (key: number) => {
    const controller = controllers.current.get(key);
    if (!controller) return;
    controllers.current.delete(key);
    controller.abort();
    change(key, { phase: "CANCELLED" });
  };

  const abortAll = () => {
    for (const controller of controllers.current.values()) controller.abort();
    controllers.current.clear();
    policyRequest.current?.abort();
  };

  useDidHide(() => {
    setVisible(false);
    for (const key of controllers.current.keys()) cancel(key);
  });
  useDidShow(() => setVisible(true));
  useEffect(() => {
    initialize(initialAttachments);
    setValidationError("");
    return abortAll;
  }, [userId, communityId]);

  const loadPolicy = async () => {
    policyRequest.current?.abort();
    const controller = new AbortController();
    policyRequest.current = controller;
    setPolicyError("");
    try {
      const result = await mediaApi.policy(purpose, controller.signal);
      if (!controller.signal.aborted) setPolicy(result);
    } catch (err) {
      if (!controller.signal.aborted) setPolicyError(err instanceof Error ? err.message : "无法读取上传配置");
    } finally {
      if (policyRequest.current === controller) policyRequest.current = null;
    }
  };

  useEffect(() => {
    if (uploadsAvailable && userId) void loadPolicy();
  }, [purpose, userId]);

  const upload = async (entry: UploadEntry) => {
    const { key, input, doodle, destination, destinationCommunityId } = entry;
    if (!input) return;
    if (controllers.current.has(key)) return;
    const controller = new AbortController();
    controllers.current.set(key, controller);
    const sameAttempt = () => controllers.current.get(key) === controller;
    change(key, { phase: "UPLOADING", progress: 0, error: undefined });
    try {
      let { file } = await mediaApi.upload(input, destination ?? purpose, controller.signal, (progress) => {
        if (sameAttempt()) change(key, { progress });
      }, destinationCommunityId ?? communityId, doodle);
      if (file.source === "DRIVE" && file.video) {
        while (sameAttempt() && ["PENDING", "PROCESSING"].includes(file.video?.status ?? "")) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          controller.signal.throwIfAborted();
          file = await mediaApi.get(file.id, controller.signal);
        }
        if (file.video?.status === "FAILED") throw new Error(file.video.error ?? "视频处理失败");
      }
      if (sameAttempt()) change(key, { phase: "UPLOADED", progress: 100, file, input: undefined });
    } catch (err) {
      if (sameAttempt()) change(key, { phase: "FAILED", error: err instanceof Error ? err.message : "上传失败" });
    } finally {
      if (sameAttempt()) controllers.current.delete(key);
    }
  };

  const add = (files: File[], doodle?: FileSummary["doodle"], destinationCommunityId?: number) => {
    if (!policy || !files.length) return;
    if (!single && files.length + items.length > maxFiles) { setValidationError("最多添加" + maxFiles + "个附件"); return; }
    const errors: string[] = [];
    const entries: UploadEntry[] = [];
    for (const input of single ? files.slice(0, 1) : files) {
      const format = policy.formats.find(({ mimeTypes }) => mimeTypes.includes(input.type));
      const anyFile = !!destinationCommunityId || policy.allowOtherFiles;
      const limit = anyFile ? MAX_UPLOAD_BYTES : format?.maxBytes;
      const problem = !input.size ? "文件为空" : !format && !anyFile ? "格式不支持，请通过云盘添加其他文件"
        : limit !== undefined && input.size > limit ? "超过上传大小限制" : "";
      if (problem) {
        errors.push(`${input.name}：${problem}`);
        continue;
      }
      entries.push({ key: ++nextKey.current, name: input.name, input, altText: "", phase: "UPLOADING", progress: 0, doodle,
        destination: destinationCommunityId ? "DRIVE" : undefined, destinationCommunityId });
    }
    setValidationError(errors.join("；"));
    if (!entries.length) return;
    if (single) for (const key of controllers.current.keys()) cancel(key);
    setItems((current) => single ? entries : [...current, ...entries]);
    for (const entry of entries) void upload(entry);
  };

  const remove = (key: number) => {
    cancel(key);
    setItems((current) => current.filter((entry) => entry.key !== key));
  };

  const move = (key: number, direction: -1 | 1) => {
    setItems((current) => {
      const index = current.findIndex((entry) => entry.key === key);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const initialize = (attachments: PostAttachment[] = []) => {
    for (const key of controllers.current.keys()) cancel(key);
    setItems(attachments.map(({ file, altText }) => ({
      key: ++nextKey.current, name: file.name, altText: altText ?? "", file, phase: "UPLOADED", progress: 100, retained: true,
    })));
  };

  const hasReadyAttachment = items.some(({ file }) => file && canSubmitAttachment(file));
  const references: PostAttachmentInput[] = items.flatMap(({ file, altText, retained }) =>
    file && (retained || (file.availability === "AVAILABLE" && (!file.reviewStatus || ["PENDING", "PUBLISHED"].includes(file.reviewStatus))))
      ? [{ fileId: file.id, ...(altText.trim() ? { altText: altText.trim() } : {}) }]
      : [],
  );

  return {
    items, policy, policyError, validationError, visible, references, hasReadyAttachment,
    uploading: items.some(({ phase }) => phase === "UPLOADING"),
    loadPolicy, add, remove, move, cancel, initialize,
    addCloud: (files: File[], id: number) => add(files, undefined, id),
    maxFiles,
    addReferences: (files: FileSummary[]) => {
      const additions = files.map(file => ({ key: ++nextKey.current, name: file.name, altText: "", phase: "UPLOADED" as const, progress: 100, file }));
      setItems(current => [...current, ...additions.filter(entry => !current.some(item => item.file?.id === entry.file.id))].slice(0, maxFiles));
    },
    clearDriveReferences: () => {
      for (const entry of items) if (entry.destination === "DRIVE") cancel(entry.key);
      setItems((current) => current.filter(({ file, destination }) => file?.source !== "DRIVE" && destination !== "DRIVE"));
    },
    retry: upload,
    setAlt: (key: number, altText: string) => change(key, { altText }),
    setFile: (key: number, file: FileSummary) => change(key, { file }),
  };
}
