import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash } from "node:crypto";
import type { DriveDeletionPreview, DriveEntries, DriveEntriesQuery, DriveEntry as EntryData,
  DriveFolder, DriveFolderPolicy, DriveMoveResult, DrivePathItem } from "@perfectly/contracts";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { DriveEntry, DriveFile, Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import type { ChangeDriveEntryDto, CreateDriveFolderDto } from "./drive.dto";
import {
  DRIVE_QUOTA_BYTES, DRIVE_TRANSACTION, driveCategory, driveName, driveUsage, findAvailableName, loadDriveFolder, lockDrive,
} from "./drive-storage";
import { FileService } from "./file.service";

const authorSelect = { id: true, username: true, displayName: true, avatarUrl: true } as const;
const entryInclude = { owner: { select: authorSelect }, file: true } as const;
type LoadedEntry = Prisma.DriveEntryGetPayload<{ include: typeof entryInclude }>;
type PathFolder = Pick<DriveEntry, "id" | "name" | "parentId">;

function folderPath(folderId: string | null, folders: Map<string, PathFolder>): DrivePathItem[] {
  const path: DrivePathItem[] = [];
  while (folderId) {
    const folder = folders.get(folderId);
    if (!folder) break;
    path.unshift({ id: folder.id, name: folder.name });
    folderId = folder.parentId;
  }
  return path;
}

function folderPolicy(folder: DriveEntry): DriveFolderPolicy {
  return { mode: folder.folderMode, userIds: Array.isArray(folder.allowedUsers) ? folder.allowedUsers.filter(id => typeof id === "number") : [] };
}

function mayCreateFolder(folder: DriveEntry, manager: boolean, userId: number) {
  const policy = folderPolicy(folder);
  return manager || policy.mode === "ALL_MEMBERS" || (policy.mode === "SELECTED_USERS" && policy.userIds.includes(userId));
}

function entryData(entry: LoadedEntry, folders: Map<string, PathFolder>, userId: number, manager: boolean): EntryData {
  const file = entry.file;
  const available = file?.status === "READY" && file.reviewStatus === "PUBLISHED";
  const owner = entry.ownerId === userId;
  const canManage = file ? available && (manager || owner) : manager;
  const canRemove = file ? canManage || (owner && file.status === "READY" && file.reviewStatus === "PENDING") : manager;
  const base = { id: entry.id, parentId: entry.parentId!, name: entry.name, path: folderPath(entry.parentId, folders),
    owner: entry.owner, canManage, canRemove, createdAt: entry.createdAt.toISOString(), updatedAt: entry.updatedAt.toISOString() };
  if (!file) return { ...base, type: "FOLDER" };
  const { id, name, mimeType, kind, size, status, reviewStatus, moderationId, error } = file;
  return { ...base, type: "FILE", file: { id, name, mimeType, kind, size, status, reviewStatus, moderationId, available,
    error, category: file.driveCategory ?? driveCategory(kind, name) } };
}

@Injectable()
export class DriveService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService, private readonly files: FileService) {}

  async list(user: AuthUser, communityId: number, query: DriveEntriesQuery): Promise<DriveEntries> {
    await this.permissions.assertCanReadCommunity(user, communityId);
    const view = query.view ?? "FOLDER";
    if (view === "CATEGORY" && !query.category) throw new BadRequestException("请选择文件分类");
    const { page, pageSize, skip } = pagination(query);
    return this.prisma.$transaction(async (tx) => {
      const folder = await loadDriveFolder(tx, communityId, query.folderId);
      const manager = await this.permissions.canManageCommunity(user, communityId, tx);
      const community = await tx.community.findUniqueOrThrow({ where: { id: communityId }, select: { status: true } });
      const pathRows = await tx.driveEntry.findMany({ where: { communityId, fileId: null, removedAt: null },
        select: { id: true, name: true, parentId: true } });
      const folders = new Map(pathRows.map(row => [row.id, row]));
      const base: Prisma.DriveEntryWhereInput = { communityId, removedAt: null, isRoot: null,
        parentId: view === "FOLDER" ? folder.id : undefined,
        name: query.keyword?.trim() ? { contains: query.keyword.trim() } : undefined };
      const pending: Prisma.DriveFileWhereInput = { status: "READY", reviewStatus: "PENDING", uploaderId: manager ? undefined : user.sub };
      const whereFiles: Prisma.DriveEntryWhereInput = { ...base, fileId: query.fileId, file: { is: {
        shared: true, driveCategory: query.category,
        OR: view === "MINE" ? [{ uploaderId: user.sub, status: "READY", reviewStatus: query.reviewStatus ?? { in: ["PENDING", "PUBLISHED", "HIDDEN"] } }]
          : [{ status: "READY", reviewStatus: "PUBLISHED" }, pending],
      } } };
      const whereFolders: Prisma.DriveEntryWhereInput = { ...base, fileId: null };
      const displayFolders = (view === "FOLDER" || view === "SEARCH") && !query.category && !query.fileId;
      const countFolders = displayFolders ? await tx.driveEntry.count({ where: whereFolders }) : 0;
      const countFiles = await tx.driveEntry.count({ where: whereFiles });
      const sortBy = query.sortBy ?? (view === "RECENT" ? "UPLOADED" : "NAME");
      const order = query.order ?? (view === "RECENT" ? "desc" : "asc");
      const orderBy: Prisma.DriveEntryOrderByWithRelationInput = {
        NAME: { name: order }, SIZE: { file: { size: order } }, UPLOADED: { createdAt: order }, UPDATED: { updatedAt: order },
      }[sortBy] as Prisma.DriveEntryOrderByWithRelationInput;
      const folderItems = skip < countFolders ? await tx.driveEntry.findMany({ where: whereFolders,
        orderBy: [sortBy === "SIZE" ? { name: "asc" } : orderBy, { id: "asc" }], skip, take: pageSize, include: entryInclude }) : [];
      const rest = pageSize - folderItems.length;
      const fileItems = rest ? await tx.driveEntry.findMany({ where: whereFiles,
        orderBy: [orderBy, { id: "asc" }], skip: Math.max(skip - countFolders, 0), take: rest, include: entryInclude }) : [];
      return { items: [...folderItems, ...fileItems].map(entry => entryData(entry, folders, user.sub, manager)),
        total: countFolders + countFiles, page, pageSize, path: folderPath(folder.id, folders),
        canCreateFolder: mayCreateFolder(folder, manager, user.sub), canManage: manager, canUpload: community.status === "NORMAL",
        quota: { usedBytes: await driveUsage(tx, communityId), maxBytes: DRIVE_QUOTA_BYTES } };
    }, { isolationLevel: "RepeatableRead" });
  }

  async folders(user: AuthUser, communityId: number, parentId?: string): Promise<DriveFolder[]> {
    await this.permissions.assertCanReadCommunity(user, communityId);
    const parent = await loadDriveFolder(this.prisma, communityId, parentId);
    const folders = await this.prisma.driveEntry.findMany({ where: { communityId, parentId: parent.id, fileId: null, removedAt: null },
      orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true,
        _count: { select: { children: { where: { fileId: null, removedAt: null } } } } } });
    return folders.map(({ id, name, _count }) => ({ id, name, hasChildren: _count.children > 0 }));
  }

  async createFolder(user: AuthUser, communityId: number, dto: CreateDriveFolderDto): Promise<DriveFolder> {
    const name = driveName(dto.name);
    return this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, communityId);
      const manager = await this.member(user, communityId, tx);
      const parent = await loadDriveFolder(tx, communityId, dto.parentId);
      if (!mayCreateFolder(parent, manager, user.sub)) throw new ForbiddenException("当前目录不允许你创建子目录");
      await findAvailableName(tx, parent, name, "ERROR");
      const folder = await tx.driveEntry.create({ data: { communityId, parentId: parent.id, name, nameKey: name, ownerId: user.sub },
        select: { id: true, name: true } });
      return { ...folder, hasChildren: false };
    }, DRIVE_TRANSACTION);
  }

  async policy(user: AuthUser, communityId: number, folderId: string): Promise<DriveFolderPolicy> {
    await this.manager(user, communityId, this.prisma);
    return folderPolicy(await loadDriveFolder(this.prisma, communityId, folderId));
  }

  async setPolicy(user: AuthUser, communityId: number, folderId: string, policy: DriveFolderPolicy): Promise<DriveFolderPolicy> {
    return this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, communityId);
      await this.manager(user, communityId, tx);
      const folder = await loadDriveFolder(tx, communityId, folderId);
      const allowedUsers = policy.mode === "SELECTED_USERS" ? policy.userIds : [];
      const count = await tx.user.count({ where: { id: { in: allowedUsers }, status: "ACTIVE", role: "USER",
        ownedCommunities: { none: { id: communityId } },
        memberships: { none: { communityId, status: "APPROVED", role: "ADMIN" } } } });
      if (count !== allowedUsers.length) throw new BadRequestException("名单中包含不存在、不可用或已有管理权的账号");
      return folderPolicy(await tx.driveEntry.update({ where: { id: folder.id }, data: { folderMode: policy.mode, allowedUsers } }));
    }, DRIVE_TRANSACTION);
  }

  async changeEntry(user: AuthUser, communityId: number, entryId: string, dto: ChangeDriveEntryDto): Promise<DriveMoveResult> {
    if (!dto.parentId && dto.name === undefined) throw new BadRequestException("请选择移动目标或输入新名称");
    return this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, communityId);
      const manager = await this.member(user, communityId, tx);
      const entry = await tx.driveEntry.findFirst({ where: { id: entryId, communityId, removedAt: null }, include: { file: true } });
      if (!entry) throw new NotFoundException("项目不存在");
      if (!entry.parentId) throw new ConflictException("根目录不能重命名或移动");
      if (entry.file && (entry.file.status !== "READY" || entry.file.reviewStatus !== "PUBLISHED")) {
        throw new ConflictException("文件尚未公开或不可用");
      }
      if (!(manager || (entry.file && entry.ownerId === user.sub))) throw new ForbiddenException("没有整理此项目的权限");
      const target = await loadDriveFolder(tx, communityId, dto.parentId ?? entry.parentId);
      if (!entry.file) {
        const folders = await tx.driveEntry.findMany({ where: { communityId, fileId: null, removedAt: null },
          select: { id: true, name: true, parentId: true } });
        if (folderPath(target.id, new Map(folders.map(folder => [folder.id, folder]))).some(folder => folder.id === entry.id)) {
          throw new ConflictException("不能将目录移入自身或下级目录");
        }
      }
      const name = await findAvailableName(tx, target, dto.name === undefined ? entry.name : driveName(dto.name),
        dto.parentId ? dto.onConflict ?? "ERROR" : "ERROR", entry.id);
      if (name === null) return { id: entry.id, name: entry.name, parentId: entry.parentId, skipped: true };
      await tx.driveEntry.update({ where: { id: entry.id }, data: { name, nameKey: name, parentId: target.id } });
      if (entry.file && name !== entry.name) await tx.driveFile.update({ where: { id: entry.file.id }, data: { name } });
      return { id: entry.id, name, parentId: target.id, skipped: false };
    }, DRIVE_TRANSACTION);
  }

  async deletionPreview(user: AuthUser, communityId: number, folderId: string): Promise<DriveDeletionPreview> {
    return this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, communityId);
      await this.manager(user, communityId, tx);
      return (await this.tree(tx, communityId, folderId)).preview;
    }, DRIVE_TRANSACTION);
  }

  async removeFolder(user: AuthUser, communityId: number, folderId: string, revision: string) {
    const files = await this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, communityId);
      await this.manager(user, communityId, tx);
      const tree = await this.tree(tx, communityId, folderId);
      if (tree.preview.revision !== revision) throw new ConflictException("目录内容已变化，请重新确认删除范围");
      for (const file of tree.files) await this.files.removeStoredFile(tx, user, file);
      await tx.driveEntry.updateMany({ where: { id: { in: tree.folders } }, data: { removedAt: new Date(), nameKey: null } });
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "DELETE_DRIVE_FOLDER",
        details: { folderId, folders: tree.preview.folders, files: tree.preview.files } } });
      return tree.files;
    }, { ...DRIVE_TRANSACTION, timeout: 120_000 });
    for (const file of files) await this.files.afterRemoval(file);
    return null;
  }

  private async tree(tx: Prisma.TransactionClient, communityId: number, folderId: string) {
    const folder = await loadDriveFolder(tx, communityId, folderId);
    if (!folder.parentId) throw new ConflictException("不能删除根目录");
    const rows = await tx.driveEntry.findMany({ where: { communityId, removedAt: null }, include: { file: true }, orderBy: { id: "asc" } });
    const childrenById = new Map<string, typeof rows>();
    for (const row of rows) {
      if (row.parentId) {
        const siblings = childrenById.get(row.parentId) ?? [];
        siblings.push(row);
        childrenById.set(row.parentId, siblings);
      }
    }
    const folders = [folder.id];
    const files: DriveFile[] = [];
    const revision = createHash("sha256").update(JSON.stringify([folder.id, folder.parentId, folder.updatedAt]));
    for (let index = 0; index < folders.length; index += 1) {
      for (const { file, id, parentId, updatedAt } of childrenById.get(folders[index]) ?? []) {
        revision.update(JSON.stringify([id, parentId, updatedAt, file?.status, file?.reviewStatus, file?.size]));
        if (!file) folders.push(id);
        else if (file.status !== "DELETED") files.push(file);
      }
    }
    const pending = files.filter(file => file.status === "READY" && file.reviewStatus === "PENDING").length;
    const releasedBytes = files.reduce((bytes, file) => bytes + (file.status === "READY" && file.reviewStatus === "PUBLISHED" ? file.size : 0), 0);
    return { folders, files, preview: { folders: folders.length - 1, files: files.length, pending, releasedBytes,
      revision: revision.digest("hex") } };
  }

  private async member(user: AuthUser, communityId: number, tx: Prisma.TransactionClient) {
    await this.permissions.assertCanReadCommunity(user, communityId, tx);
    return this.permissions.canManageCommunity(user, communityId, tx);
  }

  private async manager(user: AuthUser, communityId: number, tx: Prisma.TransactionClient) {
    if (!await this.member(user, communityId, tx)) throw new ForbiddenException("只有社区管理员可以执行此操作");
  }
}
