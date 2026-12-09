import type { FileSummary } from "@perfectly/contracts";

export function isReadyAttachment(file: FileSummary): boolean {
  return file.availability === "AVAILABLE" && (file.kind !== "VIDEO" || file.video?.status === "READY");
}
