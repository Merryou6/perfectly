import type { FileKind, FileSummary, PageResult, UserSummary } from "./index";

export interface DriveFile extends FileSummary {
  communityId: number;
  uploadedBy: UserSummary;
  uploadedAt: string;
  canRemove: boolean;
}

export interface DriveFileList extends PageResult<DriveFile> {
  canUpload: boolean;
  quota: { usedBytes: number; maxBytes: number };
}

export interface DriveFileQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  kind?: FileKind;
}


export interface DriveDownload {
  url: string;
  expiresAt: string;
}
