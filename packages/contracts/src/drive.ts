import type { FileKind, FileSummary, PageResult, PostStatus, UserSummary } from "./index";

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

export type DriveCategory = "IMAGE" | "VIDEO" | "AUDIO" | "DOCUMENT" | "ARCHIVE" | "OTHER";
export type DriveView = "FOLDER" | "RECENT" | "MINE" | "CATEGORY" | "SEARCH";
export type DriveSort = "NAME" | "SIZE" | "UPLOADED" | "UPDATED";
export type DriveFolderMode = "ADMIN_ONLY" | "SELECTED_USERS" | "ALL_MEMBERS";

export interface DrivePathItem {
  id: string;
  name: string;
}

export interface DriveFolder extends DrivePathItem {
  hasChildren: boolean;
}

export interface DriveFolderPolicy {
  mode: DriveFolderMode;
  userIds: number[];
}

export interface DriveEntriesQuery {
  folderId?: string;
  fileId?: string;
  view?: DriveView;
  keyword?: string;
  category?: DriveCategory;
  reviewStatus?: "PENDING" | "PUBLISHED" | "HIDDEN";
  sortBy?: DriveSort;
  order?: "asc" | "desc";
  page?: number;
  pageSize?: number;
}

export interface DriveStoredFile {
  id: string;
  name: string;
  kind: FileKind;
  category: DriveCategory;
  mimeType: string;
  size: number;
  status: "PROCESSING" | "READY" | "FAILED" | "DELETED";
  reviewStatus: PostStatus;
  moderationId: number;
  available: boolean;
  error: string | null;
}

interface DriveEntryBase extends DrivePathItem {
  parentId: string;
  path: DrivePathItem[];
  owner: UserSummary | null;
  createdAt: string;
  updatedAt: string;
  canManage: boolean;
  canRemove: boolean;
}

export type DriveEntry = DriveEntryBase & (
  | { type: "FOLDER" }
  | { type: "FILE"; file: DriveStoredFile }
);

export interface DriveEntries extends PageResult<DriveEntry> {
  path: DrivePathItem[];
  canUpload: boolean;
  canCreateFolder: boolean;
  canManage: boolean;
  quota: { usedBytes: number; maxBytes: number };
}

export interface DriveMoveResult {
  id: string;
  name: string;
  parentId: string;
  skipped: boolean;
}

export interface DriveDeletionPreview {
  folders: number;
  files: number;
  pending: number;
  releasedBytes: number;
  revision: string;
}
