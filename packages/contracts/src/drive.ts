import type { FileKind, FileSummary, PageResult, UserSummary } from "./index";

export interface DriveFile extends FileSummary {
  communityId: number;
  uploadedBy: UserSummary;
  uploadedAt: string;
  deletedAt?: string | null;
}

export interface DriveFileQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
  kind?: FileKind;
}

export interface DriveFileUploadInput {
  name?: string;
}

export interface DriveFileReference {
  fileId: number;
  altText?: string;
}

export interface DriveDownload {
  url: string;
  expiresAt: string;
}

export type DriveFilePage = PageResult<DriveFile>;
