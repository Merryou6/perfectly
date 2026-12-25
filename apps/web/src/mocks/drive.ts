import type { DriveCategory, DriveEntries, DriveEntry, DriveFolderPolicy, DrivePathItem } from "@perfectly/contracts";
import type { MockFile } from "./files";
import type { MockState } from "./fixtures";
import { addAudit, historyKey } from "./moderation-engine";
import { notify } from "./notification-events";
import { recordEvent } from "./channels";
import { canManage, communityById, MockError, paginate, positiveInt, requireCommunityContent, sessionAccount, type MockContext, type MockRoute } from "./router";

export interface MockDriveFolder extends DrivePathItem {
  communityId: number;
  parentId: string | null;
  ownerId: number | null;
  policy: DriveFolderPolicy;
  createdAt: number;
  updatedAt: number;
}

export const driveQuota = 10 * 1024 ** 3;
const collator = new Intl.Collator("zh-CN", { sensitivity: "base" });
const visible = (file: MockFile) => file.summary.availability === "AVAILABLE" && !file.private &&
  (!file.summary.reviewStatus || file.summary.reviewStatus === "PUBLISHED") &&
  (!file.summary.video || (!file.processingError && Date.now() >= file.uploadedAt + (file.processingMs ?? 2400)));
const driveFiles = (state: MockState, communityId: number) => Object.values(state.files ?? {}).filter(file =>
  file.purpose === "DRIVE" && file.communityId === communityId && file.summary.availability !== "DELETED");

export const mockDriveUsage = (state: MockState, communityId: number) => driveFiles(state, communityId)
  .filter(visible).reduce((total, file) => total + file.summary.size, 0);

export const driveCapacityReason = "社区云盘剩余空间不足";

export function mockDriveHasRoom(state: MockState, file: MockFile) {
  return visible(file) || file.summary.size <= Math.max(0, driveQuota - mockDriveUsage(state, file.communityId!));
}

export function rejectPendingDriveFiles(state: MockState, communityId: number) {
  for (const file of driveFiles(state, communityId)) {
    const processing = file.summary.video && Date.now() < file.uploadedAt + (file.processingMs ?? 2400);
    if (file.summary.reviewStatus !== "PENDING" || processing || mockDriveHasRoom(state, file)) continue;
    file.summary.reviewStatus = "HIDDEN";
    file.driveError = driveCapacityReason;
    const history = ((state.moderationHistory ??= {})[historyKey("FILE", file.summary.id)] ??= { audit: [], reviews: [] });
    addAudit(state, history, { source: "RULE", verdict: "HIDE", reason: driveCapacityReason, actor: null,
      matches: [], modelReviewId: history.reviews.at(-1)?.id ?? null });
    history.notice = { reason: driveCapacityReason, result: "HIDDEN" };
    notify(state, file.ownerId, { kind: "MODERATION_RESULT", title: "文件审核结果", message: driveCapacityReason, target: null });
    for (const message of state.channelMessages ?? []) {
      if (message.status === "PUBLISHED" && message.attachments?.some(entry => entry.fileId === file.summary.id)) recordEvent(state, message);
    }
  }
}

export const mockDriveRoot = (id: number): MockDriveFolder => ({ id: `root-${id}`, communityId: id, parentId: null, name: "全部文件",
  ownerId: null, policy: { mode: "ADMIN_ONLY", userIds: [] }, createdAt: 0, updatedAt: 0 });

export function mockDriveFolder(state: MockState, id: number, folderId = mockDriveRoot(id).id) {
  const root = mockDriveRoot(id);
  return folderId === root.id ? state.driveFolders?.[root.id] ?? root : findFolder(state, id, folderId);
}

function findFolder(state: MockState, id: number, folderId: string) {
  const folder = state.driveFolders?.[folderId];
  if (!folder || folder.communityId !== id) throw new MockError(404, "目录不存在或已删除");
  return folder;
}

function folderContents(state: MockState, communityId: number, parentId: string) {
  return Object.values(state.driveFolders ?? {}).filter(folder => folder.communityId === communityId && folder.parentId === parentId);
}

function mockDrivePath(state: MockState, id: number, folderId: string): DrivePathItem[] {
  const folder = mockDriveFolder(state, id, folderId);
  const path = folder.parentId ? mockDrivePath(state, id, folder.parentId) : [];
  return [...path, { id: folder.id, name: folder.name }];
}

function nameOf(value: unknown) {
  const name = typeof value === "string" ? value.trim().normalize("NFC") : "";
  if (!name || [...name].length > 255 || name === "." || name === ".." || /[\\/\p{Cc}]/u.test(name)) throw new MockError(400, "目录或文件名称不合法");
  return name;
}

function freeName(state: MockState, folder: MockDriveFolder, name: string, onConflict: unknown = "ERROR", ignore?: string) {
  const names = [...folderContents(state, folder.communityId, folder.id).filter(row => row.id !== ignore).map(row => row.name),
    ...driveFiles(state, folder.communityId).filter(file => (file.driveParentId ?? mockDriveRoot(folder.communityId).id) === folder.id &&
      `file-${file.summary.id}` !== ignore && !["HIDDEN", "REJECTED", "DELETED"].includes(file.summary.reviewStatus ?? "")).map(file => file.summary.name)];
  const exists = (candidate: string) => names.some(row => collator.compare(row, candidate) === 0);
  if (!exists(name)) return name;
  if (onConflict === "SKIP") return null;
  if (onConflict !== "AUTO_RENAME") throw new MockError(409, "这个目录中已有同名项目");
  const extension = name.match(/(?<=.)\.[^.]+$/u)?.[0] ?? "";
  const stem = name.slice(0, name.length - extension.length);
  for (let number = 1; ; number += 1) {
    const suffix = ` (${number})`;
    const end = [...extension].slice(0, 254 - suffix.length).join("");
    const candidate = [...stem].slice(0, 255 - suffix.length - [...end].length).join("") + suffix + end;
    if (!exists(candidate)) return candidate;
  }
}

export function reserveMockDriveFile(state: MockState, communityId: number, folderId: string | undefined, name: string) {
  return freeName(state, mockDriveFolder(state, communityId, folderId), nameOf(name), "AUTO_RENAME")!;
}

function scopes(context: MockContext, management = false) {
  const id = positiveInt(context.params[1]);
  requireCommunityContent(context, id);
  const { user } = sessionAccount(context).account;
  const manager = canManage(context.state, id, user);
  if (management && !manager) throw new MockError(403, "只有社区管理员可以执行此操作");
  return { id, state: context.state, user, manager };
}

function allowed(folder: MockDriveFolder, userId: number, manager: boolean) {
  return manager || folder.policy.mode === "ALL_MEMBERS" || (folder.policy.mode === "SELECTED_USERS" && folder.policy.userIds.includes(userId));
}

function category(file: MockFile): DriveCategory {
  if (file.summary.kind !== "FILE") return file.summary.kind;
  const name = file.summary.name;
  if (/\.(docx?|xlsx?|pptx?|pdf|md|txt|rtf|odt|ods|csv)$/i.test(name)) return "DOCUMENT";
  return /\.(zip|rar|7z|tar|gz|bz2|xz)$/i.test(name) ? "ARCHIVE" : "OTHER";
}

function list(context: MockContext): DriveEntries {
  const { state, id, user, manager } = scopes(context);
  const query = context.query;
  const folder = mockDriveFolder(state, id, query.get("folderId") ?? undefined);
  const view = query.get("view") ?? "FOLDER";
  const keyword = query.get("keyword")?.trim().toLowerCase();
  const fileCategory = query.get("category");
  const fileId = query.get("fileId");
  const review = query.get("reviewStatus");
  const nameMatches = (name: string) => !keyword || name.toLowerCase().includes(keyword);
  const owner = (ownerId: number | null) => {
    const user = state.accounts.find(account => account.user.id === ownerId)?.user;
    return user ? { id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl } : null;
  };
  const allFolders = Object.values(state.driveFolders ?? {}).filter(row => row.communityId === id && row.parentId);
  const folders: DriveEntry[] = (view === "FOLDER" || view === "SEARCH") && !fileCategory && !fileId ? allFolders
    .filter(row => nameMatches(row.name) && (view === "SEARCH" || row.parentId === folder.id)).map(row => ({
      id: row.id, type: "FOLDER", name: row.name, parentId: row.parentId!, owner: owner(row.ownerId),
      path: mockDrivePath(state, id, row.parentId!), createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(), canManage: manager, canRemove: manager,
    })) : [];
  const files: DriveEntry[] = driveFiles(state, id).flatMap(file => {
    const { summary, ownerId, uploadedAt, driveUpdatedAt } = file;
    const pending = summary.reviewStatus === "PENDING";
    const reviewStatus = summary.reviewStatus === "REJECTED" || file.private ? "HIDDEN" : summary.reviewStatus ?? "PUBLISHED";
    const parentId = file.driveParentId ?? mockDriveRoot(id).id;
    const available = visible(file);
    const visibleToViewer = view === "MINE" ? ownerId === user.id && (!review || review === reviewStatus) : available || pending && (manager || ownerId === user.id);
    if (!visibleToViewer || (view === "FOLDER" && parentId !== folder.id) || !nameMatches(summary.name) ||
      (fileCategory && fileCategory !== category(file)) || (fileId && fileId !== String(summary.id))) return [];
    const { name, mimeType, kind, size } = summary;
    const canManageFile = available && (manager || ownerId === user.id);
    return [{ id: `file-${summary.id}`, type: "FILE", name, parentId, owner: owner(ownerId), path: mockDrivePath(state, id, parentId),
      createdAt: new Date(uploadedAt).toISOString(), updatedAt: new Date(driveUpdatedAt ?? uploadedAt).toISOString(),
      canManage: canManageFile, canRemove: canManageFile || pending && ownerId === user.id,
      file: { id: String(summary.id), name, mimeType, kind, size, status: "READY", reviewStatus, moderationId: summary.id, available,
        category: category(file), error: file.driveError ?? null } }];
  });
  const sortBy = query.get("sortBy") ?? (view === "RECENT" ? "UPLOADED" : "NAME");
  const factor = (query.get("order") ?? (view === "RECENT" ? "desc" : "asc")) === "desc" ? -1 : 1;
  const sort = (a: DriveEntry, b: DriveEntry) => {
    let comparison = collator.compare(a.name, b.name);
    if (sortBy === "UPLOADED") comparison = a.createdAt.localeCompare(b.createdAt);
    if (sortBy === "UPDATED") comparison = a.updatedAt.localeCompare(b.updatedAt);
    if (sortBy === "SIZE" && a.type === "FILE" && b.type === "FILE") comparison = a.file.size - b.file.size;
    return comparison * factor || a.id.localeCompare(b.id);
  };
  return { ...paginate([...folders.sort(sort), ...files.sort(sort)], query), path: mockDrivePath(state, id, folder.id),
    canManage: manager, canUpload: communityById(state, id).status === "NORMAL", canCreateFolder: allowed(folder, user.id, manager),
    quota: { maxBytes: driveQuota, usedBytes: mockDriveUsage(state, id) } };
}

function deletion(state: MockState, id: number, folderId: string) {
  const folder = mockDriveFolder(state, id, folderId);
  if (!folder.parentId) throw new MockError(409, "不能删除根目录");
  const folders = [folder.id];
  for (let index = 0; index < folders.length; index += 1) folders.push(...folderContents(state, id, folders[index]).map(row => row.id));
  const files = driveFiles(state, id).filter(file => file.driveParentId && folders.includes(file.driveParentId));
  const pending = files.filter(file => file.summary.reviewStatus === "PENDING").length;
  const releasedBytes = files.filter(visible).reduce((total, file) => total + file.summary.size, 0);
  const items = folders.map(folder => [folder, state.driveFolders?.[folder]?.updatedAt]);
  const revision = JSON.stringify([items, files.map(file => [file.summary.id, file.driveParentId, file.driveUpdatedAt, file.summary.reviewStatus])]);
  return { folders, files, preview: { folders: folders.length - 1, files: files.length, pending, releasedBytes, revision } };
}

export const mockDriveRoutes: MockRoute[] = [
  ["GET", /^\/users\/search$/, context => {
    const { state, query } = context;
    const { user } = sessionAccount(context).account;
    const param = query.get("driveCommunityId");
    const id = param ? positiveInt(param) : undefined;
    if (id !== undefined) {
      requireCommunityContent(context, id);
      if (!canManage(state, id, user)) throw new MockError(403, "只有社区管理员可以执行此操作");
    }
    const keyword = query.get("keyword")?.trim().toLowerCase();
    const items = keyword ? state.accounts.map(account => account.user).filter(candidate => candidate.status === "ACTIVE" &&
      (id === undefined || !canManage(state, id, candidate)) &&
      (candidate.username.toLowerCase().includes(keyword) || candidate.displayName.toLowerCase().includes(keyword))) : [];
    return paginate(items.map(({ id, username, displayName, avatarUrl }) => ({ id, username, displayName, avatarUrl })), query);
  }],
  ["GET", /^\/communities\/(\d+)\/drive$/, list],
  ["GET", /^\/communities\/(\d+)\/drive\/folders$/, context => {
    const { state, id } = scopes(context);
    const folder = mockDriveFolder(state, id, context.query.get("parentId") ?? undefined);
    return folderContents(state, id, folder.id).sort((a, b) => collator.compare(a.name, b.name))
      .map(row => ({ id: row.id, name: row.name, hasChildren: folderContents(state, id, row.id).length > 0 }));
  }],
  ["POST", /^\/communities\/(\d+)\/drive\/folders$/, context => {
    const { state, id, user, manager } = scopes(context);
    const data = context.request.data as { parentId?: string; name?: string };
    const folder = mockDriveFolder(state, id, data.parentId);
    if (!allowed(folder, user.id, manager)) throw new MockError(403, "当前目录不允许你创建子目录");
    const name = freeName(state, folder, nameOf(data.name))!;
    const child = { id: `folder-${state.nextId++}`, name, communityId: id, parentId: folder.id, ownerId: user.id,
      createdAt: Date.now(), updatedAt: Date.now(), policy: { mode: "ADMIN_ONLY", userIds: [] } } as const;
    (state.driveFolders ??= {})[child.id] = { ...child, policy: { ...child.policy, userIds: [] } };
    return { id: child.id, name, hasChildren: false };
  }],
  ["GET", /^\/communities\/(\d+)\/drive\/folders\/([\w-]+)\/policy$/, context => {
    const { state, id } = scopes(context, true);
    return mockDriveFolder(state, id, context.params[2]).policy;
  }],
  ["PUT", /^\/communities\/(\d+)\/drive\/folders\/([\w-]+)\/policy$/, context => {
    const { state, id } = scopes(context, true);
    const folder = mockDriveFolder(state, id, context.params[2]);
    const data = context.request.data as DriveFolderPolicy;
    if (!["ADMIN_ONLY", "SELECTED_USERS", "ALL_MEMBERS"].includes(data.mode)) throw new MockError(400, "目录权限模式无效");
    const userIds = data.mode === "SELECTED_USERS" ? [...new Set(data.userIds)] : [];
    if (userIds.some(idToCheck => !state.accounts.some(({ user }) => user.id === idToCheck && user.status === "ACTIVE" && !canManage(state, id, user)))) {
      throw new MockError(400, "名单中包含不存在、不可用或已有管理权的账号");
    }
    (state.driveFolders ??= {})[folder.id] = { ...folder, policy: { mode: data.mode, userIds }, updatedAt: Date.now() };
    return { mode: data.mode, userIds };
  }],
  ["PATCH", /^\/communities\/(\d+)\/drive\/entries\/([\w-]+)$/, context => {
    const { state, id, user, manager } = scopes(context);
    const entryId = context.params[2];
    const file = entryId.startsWith("file-") ? driveFiles(state, id).find(file => file.summary.id === Number(entryId.slice(5))) : undefined;
    const folder = file ? null : mockDriveFolder(state, id, entryId);
    const parentId = file ? file.driveParentId ?? mockDriveRoot(id).id : folder?.parentId;
    if (!parentId) throw new MockError(409, "根目录不能重命名或移动");
    if (!(manager || file?.ownerId === user.id)) throw new MockError(403, "没有整理此项目的权限");
    if (file && !visible(file)) throw new MockError(409, "文件尚未公开或不可用");
    const { name, parentId: requestedId, onConflict } = context.request.data as { name?: string; parentId?: string; onConflict?: string };
    const target = mockDriveFolder(state, id, requestedId ?? parentId);
    if (folder && mockDrivePath(state, id, target.id).some(row => row.id === folder.id)) throw new MockError(409, "不能将目录移入自身或下级目录");
    const original = file?.summary.name ?? folder!.name;
    const resolved = freeName(state, target, name === undefined ? original : nameOf(name), requestedId ? onConflict : "ERROR", entryId);
    if (resolved === null) return { id: entryId, name: original, parentId, skipped: true };
    if (file) { file.driveParentId = target.id; file.summary.name = resolved; file.driveUpdatedAt = Date.now(); }
    if (folder) { folder.parentId = target.id; folder.name = resolved; folder.updatedAt = Date.now(); }
    return { id: entryId, name: resolved, parentId: target.id, skipped: false };
  }],
  ["GET", /^\/communities\/(\d+)\/drive\/folders\/([\w-]+)\/deletion-preview$/, context => {
    const { state, id } = scopes(context, true);
    return deletion(state, id, context.params[2]).preview;
  }],
  ["DELETE", /^\/communities\/(\d+)\/drive\/folders\/([\w-]+)$/, context => {
    const { state, id } = scopes(context, true);
    const tree = deletion(state, id, context.params[2]);
    if ((context.request.data as { revision: string }).revision !== tree.preview.revision) throw new MockError(409, "目录内容已变化，请重新确认删除范围");
    for (const file of tree.files) {
      file.summary.availability = "DELETED";
      file.summary.reviewStatus = "DELETED";
      for (const message of state.channelMessages ?? []) {
        if (message.status === "PUBLISHED" && message.attachments?.some(entry => entry.fileId === file.summary.id)) recordEvent(state, message);
      }
    }
    for (const folder of tree.folders) delete state.driveFolders?.[folder];
    return null;
  }],
];
