import { BadRequestException, ConflictException, NotFoundException } from "@nestjs/common";
import { extname } from "node:path";
import type { DriveCategory, FileKind } from "@perfectly/contracts";
import type { DriveEntry, Prisma } from "../../generated/prisma/client";

export const DRIVE_QUOTA_BYTES = 10 * 1024 ** 3;
export const DRIVE_CAPACITY_REASON = "社区云盘剩余空间不足";
export const DRIVE_ROOT = { isRoot: true, name: "全部文件" } as const;
export const DRIVE_TRANSACTION = { isolationLevel: "ReadCommitted" } as const;

const NAME_LIMIT = 255;
const DOCUMENT = /\.(docx?|xlsx?|pptx?|pdf|md|txt|rtf|odt|ods|csv)$/i;
const ARCHIVE = /\.(zip|rar|7z|tar|gz|bz2|xz)$/i;

export function driveName(input: string) {
  const name = input.trim().normalize("NFC");
  if (!name || [...name].length > NAME_LIMIT || name === "." || name === ".." || /[\\/\p{Cc}]/u.test(name)) {
    throw new BadRequestException("名称不能为空、超过255字或包含路径分隔符与控制字符");
  }
  return name;
}

export function driveCategory(kind: FileKind, name: string): DriveCategory {
  if (kind !== "FILE") return kind;
  if (DOCUMENT.test(name)) return "DOCUMENT";
  if (ARCHIVE.test(name)) return "ARCHIVE";
  return "OTHER";
}

export async function lockDrive(tx: Prisma.TransactionClient, communityId: number) {
  const community = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM community WHERE id = ${communityId} FOR UPDATE`;
  if (!community.length) throw new NotFoundException("社区不存在");
}

export async function loadDriveFolder(tx: Prisma.TransactionClient, communityId: number, folderId?: string) {
  const folder = await tx.driveEntry.findFirst({
    where: { communityId, fileId: null, removedAt: null, ...(folderId ? { id: folderId } : { isRoot: true }) },
  });
  if (!folder) throw new NotFoundException("目标目录不存在或已删除");
  return folder;
}

export async function driveUsage(tx: Prisma.TransactionClient, communityId: number) {
  const [quota] = await tx.$queryRaw<{ used: Prisma.Decimal }[]>`SELECT COALESCE(SUM(size), 0) AS used
    FROM drive_file WHERE community_id = ${communityId} AND shared = TRUE AND status = 'READY' AND review_status = 'PUBLISHED'`;
  return Number(quota.used);
}

export function checkDriveCapacity(usedBytes: number, requiredBytes: number) {
  const availableBytes = Math.max(0, DRIVE_QUOTA_BYTES - usedBytes);
  if (requiredBytes > availableBytes) {
    throw new ConflictException({ message: DRIVE_CAPACITY_REASON, availableBytes, requiredBytes });
  }
}

function suffixedName(name: string, number: number) {
  const extension = extname(name);
  const suffix = ` (${number})`;
  const preservedExtension = [...extension].slice(0, NAME_LIMIT - suffix.length - 1).join("");
  const stem = name.slice(0, name.length - extension.length);
  const preservedStem = [...stem].slice(0, NAME_LIMIT - [...preservedExtension].length - suffix.length).join("");
  return preservedStem + suffix + preservedExtension;
}

export async function findAvailableName(tx: Prisma.TransactionClient, directory: DriveEntry, name: string,
  onConflict: "AUTO_RENAME" | "SKIP" | "ERROR", excludeId?: string): Promise<string | null> {
  for (let index = 0; ; index += 1) {
    const candidate = index === 0 ? name : suffixedName(name, index);
    // The collation of this unique index also determines equality here.
    const existing = await tx.driveEntry.findUnique({
      where: { parentId_nameKey: { parentId: directory.id, nameKey: candidate } }, select: { id: true },
    });
    if (!existing || existing.id === excludeId) return candidate;
    if (onConflict === "SKIP") return null;
    if (onConflict === "ERROR") throw new ConflictException("这个目录中已有同名项目");
  }
}
