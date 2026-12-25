import type { FileSummary } from "@perfectly/contracts";

export function isReadyAttachment(file: FileSummary): boolean {
  return file.availability === "AVAILABLE" && (!file.reviewStatus || file.reviewStatus === "PUBLISHED")
    && (file.kind !== "VIDEO" || file.video?.status === "READY");
}

export function canSubmitAttachment(file: FileSummary): boolean {
  return isReadyAttachment(file) || (file.source === "DRIVE" && file.reviewStatus === "PENDING"
    && file.availability === "AVAILABLE" && (file.kind !== "VIDEO" || file.video?.status === "READY"));
}
