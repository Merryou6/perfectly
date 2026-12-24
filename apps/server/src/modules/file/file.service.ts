import { decodeUploadName, normalizeUploadName } from "./upload-name";
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, Logger,
  NotFoundException, Optional, ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { copyFile, mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { promisify } from "node:util";
import uploadPolicy from "@perfectly/contracts/upload-policy.json";
import { decorationUsesAsset } from "@perfectly/contracts/decoration-policy";
import type { DecorationUpload } from "@perfectly/contracts";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Prisma, type DriveFile, type PostStatus } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { HookService } from "../hooks/hook.service";
import {
  DRIVE_CAPACITY_REASON, DRIVE_QUOTA_BYTES, DRIVE_TRANSACTION,
  checkDriveCapacity, driveCategory, driveName, driveUsage, findAvailableName, loadDriveFolder, lockDrive,
} from "./drive-storage";

const { maxUploadBytes: MAX_UPLOAD_BYTES } = uploadPolicy;
const run = promisify(execFile);
const FILE_ROUTE = "/api/v1/files";
const publicComment: Prisma.CommentWhereInput = {
  status: "PUBLISHED",
  OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }],
  post: { status: "PUBLISHED" },
};

const visibleFile: Prisma.DriveFileWhereInput[] = [
  { shared: true }, { posts: { some: { post: { status: "PUBLISHED" } } } },
  { comments: { some: { comment: publicComment } } },
];

interface Upload {
  originalname: string;
  mimetype: string;
  path: string;
  size: number;
}

export type FileReviewType = "FILE" | "COMMENT_ATTACHMENT";
export type MediaEvidence = { imageDataUrl?: string; audioPath?: string };
type UploadReview = (file: DriveFile, evidence: MediaEvidence) =>
  Promise<{
    status: PostStatus;
    reason?: string;
    record(tx: Prisma.TransactionClient, capacityRejected: boolean, rejected: DriveFile[]): Promise<void>;
  }>;

type FileReviewTransition = {
  status: PostStatus;
  firstPublication: boolean;
  capacityRejected: boolean;
  name: string;
  error: string | null;
};

const LEASE_MS = 4 * 60_000;
const STAGING_TIMEOUT_MS = 3 * 60_000;
const DAY_MS = 86_400_000;
const MAX_PROCESSING_PER_ACCOUNT = 3;
const MAX_PROCESSING = 12;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function draftStorageKey(id: string, key: string | null) {
  return key && uuid.test(id) && key.startsWith(`${id}-`) && uuid.test(key.slice(id.length + 1)) ? key : null;
}

const formats = [
  { extensions: [".png"], mimes: ["image/png"], kind: "IMAGE", matches: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) },
  { extensions: [".jpg", ".jpeg"], mimes: ["image/jpeg"], kind: "IMAGE", matches: (b: Buffer) => b.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) },
  { extensions: [".gif"], mimes: ["image/gif"], kind: "IMAGE", matches: (b: Buffer) => /^GIF8[79]a/.test(b.toString("ascii", 0, 6)) },
  { extensions: [".webp"], mimes: ["image/webp"], kind: "IMAGE", matches: (b: Buffer) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
  { extensions: [".mp4", ".mov", ".m4v"], mimes: ["video/mp4", "video/quicktime", "video/x-m4v"], kind: "VIDEO", matches: (b: Buffer) => b.toString("ascii", 4, 8) === "ftyp" },
  { extensions: [".mp4", ".m4a"], mimes: ["audio/mp4", "audio/x-m4a"], kind: "AUDIO", matches: (b: Buffer) => b.toString("ascii", 4, 8) === "ftyp" },
  { extensions: [".webm"], mimes: ["video/webm", "audio/webm"], kind: "VIDEO", matches: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex")) },
  { extensions: [".mp3"], mimes: ["audio/mpeg"], kind: "AUDIO", matches: (b: Buffer) => b.toString("ascii", 0, 3) === "ID3" || (b[0] === 255 && (b[1] & 224) === 224) },
  { extensions: [".ogg", ".opus"], mimes: ["audio/ogg", "application/ogg"], kind: "AUDIO", matches: (b: Buffer) => b.toString("ascii", 0, 4) === "OggS" },
  { extensions: [".wav"], mimes: ["audio/wav", "audio/x-wav"], kind: "AUDIO", matches: (b: Buffer) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WAVE" },
  { extensions: [".pdf"], mimes: ["application/pdf"], kind: "FILE", matches: (b: Buffer) => b.toString("ascii", 0, 5) === "%PDF-" },
  { extensions: [".zip"], mimes: ["application/zip", "application/x-zip-compressed"], kind: "FILE", matches: (b: Buffer) => b.subarray(0, 4).equals(Buffer.from("504b0304", "hex")) || b.subarray(0, 4).equals(Buffer.from("504b0506", "hex")) },
] as const;

export function attachmentData(file: DriveFile, previewUrl?: string) {
  const available = file.status === "READY" && (file.reviewStatus === "PUBLISHED" || previewUrl !== undefined);
  return {
    id: file.id, kind: file.kind, url: available ? previewUrl ?? `${FILE_ROUTE}/${file.id}/content` : null,
    available, name: file.name, mimeType: file.mimeType, shared: file.shared, reviewStatus: file.reviewStatus,
    size: file.size, duration: file.duration ?? undefined,
    doodle: file.doodle, reusable: file.doodle && file.reusable, copiedFromId: file.copiedFromId,
  };
}

export function contentAttachmentData(file: DriveFile, status: PostStatus) {
  const attachment = attachmentData(file);
  return file.shared || status === "PUBLISHED" ? attachment
    : { ...attachment, url: null, available: false, reviewStatus: status };
}

@Injectable()
export class FileService {
  readonly events = new EventEmitter();
  private readonly directory: string;
  private readonly retentionMs?: number;
  private readonly logger = new Logger(FileService.name);

  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly config: ConfigService, private readonly jwt: JwtService,
    @Optional() private readonly hooks?: HookService,
  ) {
    this.directory = resolve(config.get("UPLOAD_DIR", "../../.local/uploads"));
    const days = config.get<string>("UPLOAD_DRAFT_RETENTION_DAYS");
    if (days && days !== "0") {
      if (!/^\d+$/.test(days) || Number(days) < 7 || Number(days) > 365) {
        throw new Error("UPLOAD_DRAFT_RETENTION_DAYS must be 0 (disabled) or an integer from 7 to 365");
      }
      this.retentionMs = Number(days) * DAY_MS;
    }
  }

  async stage(user: AuthUser, communityId: number, shared: boolean, upload: Upload | undefined,
    options: { doodle: boolean; reusable: boolean; originalId?: string; reviewType: FileReviewType; folderId?: string; uploadId?: string; decorationAsset?: boolean }) {
    const { doodle, reusable, originalId, reviewType, folderId, uploadId, decorationAsset = false } = options;
    if (!upload || upload.size <= 0) throw new BadRequestException("请上传非空文件");
    if (upload.size > MAX_UPLOAD_BYTES) throw new HttpException("文件超过 200 MiB 上限", HttpStatus.PAYLOAD_TOO_LARGE);
    const community = await this.prisma.community.findUnique({ where: { id: communityId } });
    if (!community) throw new NotFoundException("社区不存在");
    if (community.status !== "NORMAL") throw new ForbiddenException("社区当前不可上传文件");
    if (decorationAsset) await this.permissions.assertCanManageCommunity(user, communityId);
    else await this.permissions.assertCanReadCommunity(user, communityId);
    if (!shared && !decorationAsset && (folderId || uploadId)) throw new BadRequestException("直传附件不能指定云盘目录或上传编号");
    const name = shared ? driveName(decodeUploadName(upload.originalname)) : normalizeUploadName(upload.originalname);
    if (!name || name.length > 255) throw new BadRequestException("文件名长度不合法");
    const extension = extname(name).toLowerCase();
    const handle = await open(upload.path, "r");
    const header = Buffer.alloc(16);
    const { bytesRead } = await handle.read(header, 0, header.length, 0).finally(() => handle.close());
    const format = formats.find((entry) =>
      (entry.extensions as readonly string[]).includes(extension)
      && (entry.mimes as readonly string[]).includes(upload.mimetype) && entry.matches(header.subarray(0, bytesRead)),
    );
    const kind = format?.kind ?? "FILE";
    if (decorationAsset && kind !== "IMAGE" && kind !== "VIDEO") throw new BadRequestException("装修只支持有效的图片或视频");
    if (kind === "FILE" && !shared) throw new BadRequestException("直传仅支持有效的图片、音频或视频，其他文件请上传到社区云盘");
    if ((doodle && kind !== "IMAGE") || ((reusable || originalId) && !doodle)) throw new BadRequestException("只有图片涂鸦支持复用");
    if (originalId && !await this.prisma.driveFile.findFirst({ where: {
      id: originalId, communityId, status: "READY", reviewStatus: "PUBLISHED", doodle: true, reusable: true, OR: visibleFile,
    }, select: { id: true } })) throw new NotFoundException("原作不存在或未开放复用");
    const media = kind === "VIDEO" || kind === "AUDIO";
    const id = uploadId ?? randomUUID();
    const input = `${this.path(id)}.input`;
    let staged: DriveFile | undefined;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const reserved = await this.prisma.$transaction(async (tx) => {
        if (shared) {
          await lockDrive(tx, communityId);
          await this.permissions.assertCanReadCommunity(user, communityId, tx);
        }
        // Serialize intake across different API instances for this account.
        // Multiple accounts may reserve a slot simultaneously; the worker
        // remains capped independently of this backlog check.
        await tx.$queryRaw`SELECT id FROM user WHERE id = ${user.sub} FOR UPDATE`;
        const folder = shared ? await loadDriveFolder(tx, communityId, folderId) : undefined;
        if (uploadId) {
          const existing = await tx.driveFile.findUnique({ where: { id }, include: { driveEntry: { select: { parentId: true } } } });
          if (existing) {
            if (existing.shared !== shared || existing.decorationAsset !== decorationAsset || existing.communityId !== communityId || existing.uploaderId !== user.sub ||
              existing.driveEntry?.parentId !== folder?.id || existing.status === "DELETED") throw new ConflictException("此上传编号已失效");
            return { file: existing, reused: true };
          }
        }
        if (await tx.driveFile.count({ where: { uploaderId: user.sub, status: "PROCESSING" } }) >= MAX_PROCESSING_PER_ACCOUNT) {
          throw new HttpException("已有多个文件正在处理，请稍后重试", HttpStatus.TOO_MANY_REQUESTS);
        }
        if (await tx.driveFile.count({ where: { status: "PROCESSING" } }) >= MAX_PROCESSING) {
          throw new ServiceUnavailableException("媒体处理队列暂时繁忙，请稍后重试");
        }
        if (folder) checkDriveCapacity(await driveUsage(tx, communityId), upload.size);
        const displayName = folder ? (await findAvailableName(tx, folder, name, "AUTO_RENAME"))! : name;
        const file = await tx.driveFile.create({
          data: { id, communityId, uploaderId: user.sub, name: displayName, mimeType: format ? upload.mimetype : "application/octet-stream",
            kind, size: upload.size, status: "PROCESSING", reviewStatus: decorationAsset ? "PUBLISHED" : "PENDING", shared, decorationAsset, doodle, reusable, copiedFromId: originalId,
            driveCategory: folder ? driveCategory(kind, name) : undefined,
            driveEntry: folder ? { create: { communityId, parentId: folder.id, ownerId: user.sub, name: displayName, nameKey: displayName } } : undefined },
        });
        return { file, reused: false };
      }, shared ? DRIVE_TRANSACTION : undefined);
      if (reserved.reused) return { file: reserved.file, lease: undefined };
      staged = reserved.file;
      await copyFile(upload.path, input, constants.COPYFILE_EXCL);
      const lease = media ? undefined : randomUUID();
      const file = await this.prisma.driveFile.update({
        where: { id, status: "PROCESSING" },
        data: { reviewType, processingLease: lease, leaseExpiresAt: lease ? new Date(Date.now() + LEASE_MS) : undefined },
      });
      return { file, lease };
    } catch (error) {
      if (staged) {
        await this.fail(staged, null, "接收文件失败，请重新上传");
        await this.cleanup(input);
      }
      throw error;
    }
  }

  async claim() {
    const now = new Date();
    const where = {
      status: "PROCESSING" as const,
      reviewType: { in: ["FILE" as const, "COMMENT_ATTACHMENT" as const] },
      OR: [{ processingLease: null }, { leaseExpiresAt: { lte: now } }],
    };
    const file = await this.prisma.driveFile.findFirst({ where, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    if (!file) return null;
    const lease = randomUUID();
    const claimed = await this.prisma.driveFile.updateMany({
      where: { ...where, id: file.id },
      data: { processingLease: lease, leaseExpiresAt: new Date(+now + LEASE_MS) },
    });
    if (!claimed.count) return null;
    if (file.processingLease) {
      const abandoned = this.path(`${file.id}-${file.processingLease}`);
      await Promise.all([this.cleanup(abandoned), this.cleanup(`${abandoned}.jpg`)]);
    }
    return { file, lease };
  }

  async completeUpload(staged: DriveFile, lease: string, review: UploadReview, propagateInputError = false) {
    const id = staged.id;
    const storageKey = `${id}-${lease}`;
    const path = this.path(storageKey);
    const input = `${this.path(id)}.input`;
    const extension = extname(staged.name).toLowerCase();
    const media = staged.kind === "VIDEO" || staged.kind === "AUDIO";
    try {
      let duration: number | undefined;
      let mimeType = staged.mimeType;
      let kind = staged.kind;
      if (media) {
        const probe = await run(this.config.get("FFPROBE_PATH", "ffprobe"), [
          "-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", "-protocol_whitelist", "file", input,
        ], { timeout: 12_000, maxBuffer: 256_000 });
        const data = JSON.parse(probe.stdout) as { streams?: { codec_type: string }[]; format?: { duration?: string } };
        const seconds = Number(data.format?.duration);
        if (Number.isFinite(seconds) && seconds > 0) duration = seconds;
        if (staged.kind === "VIDEO" && data.streams?.some(({ codec_type }) => codec_type === "video")) {
          await run(this.config.get("FFMPEG_PATH", "ffmpeg"), [
            "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", input, "-map", "0:v:0", "-map", "0:a:0?",
            "-c:v", "libx264", "-threads", "2", "-preset", "veryfast", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
            "-pix_fmt", "yuv420p", "-c:a", "aac", "-fs", String(MAX_UPLOAD_BYTES + 1), "-movflags", "+faststart", "-f", "mp4", path,
          ], { timeout: 120_000, maxBuffer: 256_000 });
          mimeType = "video/mp4";
        } else {
          if (staged.decorationAsset) throw new BadRequestException("装修视频必须包含视频画面");
          if (!data.streams?.some(({ codec_type }) => codec_type === "audio")) throw new Error("Missing audio stream");
          if (staged.kind === "VIDEO" && extension !== ".webm") throw new Error("Missing video stream");
          kind = "AUDIO";
          if (extension === ".webm") mimeType = "audio/webm";
          if (duration === undefined) {
            const decoded = await run(this.config.get("FFMPEG_PATH", "ffmpeg"), [
              "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", input, "-map", "0:a:0",
              "-progress", "pipe:1", "-nostats", "-f", "null", "-",
            ], { timeout: 20_000, maxBuffer: 256_000 });
            const time = [...decoded.stdout.matchAll(/^out_time_us=(\d+)$/gm)].at(-1)?.[1];
            duration = Number(time) / 1_000_000;
            if (!Number.isFinite(duration) || duration <= 0) throw new Error("Audio duration is unavailable");
          }
          await copyFile(input, path);
        }
      } else {
        await copyFile(input, path);
      }
      const { size } = await stat(path);
      if (size <= 0 || size >= MAX_UPLOAD_BYTES + 1) throw new Error("Output exceeds upload size limit");
      const output = { ...staged, mimeType, kind, size, storageKey };
      const result = staged.shared ? await review(output, await this.moderationEvidence(output)) : undefined;
      const { file, transition, rejected } = await this.prisma.$transaction(async (tx) => {
        if (staged.shared) await lockDrive(tx, staged.communityId);
        const current = await tx.driveFile.findUniqueOrThrow({ where: { id, status: "PROCESSING", processingLease: lease } });
        const transition = await this.prepareReview(tx, { ...current, size }, result?.status ?? "PUBLISHED");
        const completed = await tx.driveFile.update({
          where: { id, status: "PROCESSING", processingLease: lease },
          data: { status: "READY", reviewStatus: transition.status, storageKey, size, kind, mimeType, duration,
            name: transition.name, error: transition.error ?? (transition.status === "HIDDEN" ? result?.reason : null),
            driveCategory: staged.shared ? driveCategory(kind, transition.name) : undefined,
            firstPublishedAt: transition.firstPublication ? new Date() : undefined,
            processingLease: null, leaseExpiresAt: null,
            draftExpiresAt: this.retentionMs && !staged.shared && !staged.decorationAsset
              ? new Date(Date.now() + this.retentionMs) : null },
        });
        const rejected = transition.status === "PUBLISHED" && completed.shared
          ? await this.rejectOverCapacity(tx, completed.communityId) : [];
        await result?.record(tx, transition.capacityRejected, rejected);
        return { file: completed, transition, rejected };
      }, staged.shared ? DRIVE_TRANSACTION : undefined);
      this.publishFileChanges(file, transition.firstPublication, rejected);
      await this.cleanup(input);
      return this.describe(file);
    } catch (error) {
      let message = "文件处理失败，请检查格式或重新上传";
      if (error instanceof BadRequestException) {
        message = error.message;
      } else if (error instanceof Error && "syscall" in error && typeof error.syscall === "string" &&
        error.syscall.startsWith("spawn ") && "code" in error && ["ENOENT", "EACCES", "EPERM"].includes(String(error.code))) {
        this.logger.error(`无法启动音视频处理工具（${error.code}），请检查 FFMPEG_PATH 和 FFPROBE_PATH`);
        message = "服务器无法启动音视频处理工具，请检查 FFmpeg 和 FFprobe 配置后重新上传";
      }
      const file = await this.prisma.driveFile.findUniqueOrThrow({ where: { id } });
      if (file.storageKey === storageKey) return this.describe(file);
      const failed = await this.fail(file, lease, message);
      await this.cleanup(path);
      if (failed.count) await this.cleanup(input);
      if (error instanceof BadRequestException && propagateInputError) throw error;
      return this.describe(failed.count ? await this.prisma.driveFile.findUniqueOrThrow({ where: { id } }) : file);
    }
  }

  async prepareReview(tx: Prisma.TransactionClient, file: DriveFile, requestedStatus: PostStatus): Promise<FileReviewTransition> {
    const transition = { status: requestedStatus, name: file.name, error: file.error, firstPublication: false, capacityRejected: false };
    if (!file.shared) return transition;
    const entry = await tx.driveEntry.findUnique({ where: { fileId: file.id } });
    if (!entry || entry.removedAt || !entry.parentId) throw new ConflictException("文件已移除，请刷新后再试");
    const canAppear = requestedStatus === "PUBLISHED" || requestedStatus === "PENDING";
    const wasCounted = file.status === "READY" && file.reviewStatus === "PUBLISHED";
    const capacityRejected = canAppear && !wasCounted && file.size > Math.max(0, DRIVE_QUOTA_BYTES - await driveUsage(tx, file.communityId));
    const status = capacityRejected ? "HIDDEN" : requestedStatus;
    let name = entry.name;
    let nameKey: string | null = null;
    if (canAppear && !capacityRejected) {
      const folder = await loadDriveFolder(tx, file.communityId, entry.parentId);
      name = (await findAvailableName(tx, folder, entry.name, "AUTO_RENAME", entry.id))!;
      nameKey = name;
    }
    await tx.driveEntry.update({ where: { id: entry.id }, data: { name, nameKey,
      removedAt: status === "DELETED" ? new Date() : undefined } });
    return { status, name, capacityRejected, firstPublication: status === "PUBLISHED" && !file.firstPublishedAt,
      error: capacityRejected ? DRIVE_CAPACITY_REASON : null };
  }

  async rejectOverCapacity(tx: Prisma.TransactionClient, communityId: number) {
    const bytes = Math.max(0, DRIVE_QUOTA_BYTES - await driveUsage(tx, communityId));
    const files = await tx.driveFile.findMany({ where: { communityId, shared: true,
      status: "READY", reviewStatus: "PENDING", size: { gt: bytes } } });
    if (!files.length) return [];
    const ids = files.map(({ id }) => id);
    await tx.driveFile.updateMany({ where: { id: { in: ids } }, data: { reviewStatus: "HIDDEN", error: DRIVE_CAPACITY_REASON } });
    await tx.driveEntry.updateMany({ where: { fileId: { in: ids } }, data: { nameKey: null } });
    return files;
  }

  publishFileChanges(file: DriveFile, firstPublication: boolean, rejected: DriveFile[]) {
    if (file.shared) this.notifyAttachmentChange(file.moderationId);
    for (const item of rejected) this.notifyAttachmentChange(item.moderationId);
    if (firstPublication) {
      void this.dispatchDrivePublication(file).catch(error => this.logger.warn(error instanceof Error ? error.message : "云盘公开回调失败"));
    }
  }

  private async dispatchDrivePublication(file: DriveFile) {
    const uploader = await this.prisma.user.findUnique({ where: { id: file.uploaderId }, select: { role: true } });
    if (uploader) await this.runDriveHook("AFTER_FILE_UPLOAD", file, { sub: file.uploaderId, role: uploader.role });
  }

  private runDriveHook(event: "AFTER_FILE_UPLOAD" | "BEFORE_FILE_DOWNLOAD", file: DriveFile, actor: Pick<AuthUser, "sub" | "role">) {
    if (!this.hooks) throw new ServiceUnavailableException("社区回调服务不可用");
    const { id, name, size, mimeType, uploaderId } = file;
    const data = { actor, file: { id, name, size, mimeType, uploaderId } };
    return this.hooks.dispatch(file.communityId, event, data);
  }

  async assertExplicitDownload(user: AuthUser | undefined, file: DriveFile) {
    if (!file.shared) return;
    await this.permissions.assertCanReadCommunity(user, file.communityId);
    const reason = await this.runDriveHook("BEFORE_FILE_DOWNLOAD", file, user!);
    if (reason) throw new ForbiddenException(reason);
  }

  async moderationEvidence(file: Pick<DriveFile, "id" | "kind" | "mimeType" | "size" | "shared" | "storageKey">): Promise<MediaEvidence> {
    const path = this.storagePath(file);
    if (file.kind === "AUDIO") return { audioPath: path };
    if (this.config.get("AI_VISION_ENABLED") !== "true") return {};
    if (file.kind === "IMAGE" && file.size <= (file.shared ? 4 * 1024 * 1024 : 512_000)) {
      const image = await readFile(path).catch(() => undefined);
      return image ? { imageDataUrl: `data:${file.mimeType};base64,${image.toString("base64")}` } : {};
    }
    if (file.kind !== "VIDEO" && (file.kind !== "IMAGE" || file.shared)) return {};
    const frame = await run(this.config.get("FFMPEG_PATH", "ffmpeg"), [
      "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", path, "-frames:v", "1", "-vf",
      "scale=480:480:force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-f", "image2pipe", "-c:v", "mjpeg", "pipe:1",
    ], { timeout: 5000, maxBuffer: 512_000, encoding: "buffer" }).then(({ stdout }) => stdout).catch(() => undefined);
    return frame?.length ? { imageDataUrl: `data:image/jpeg;base64,${frame.toString("base64")}` } : {};
  }

  async expireAbandonedStaging() {
    const where = { status: "PROCESSING" as const, reviewType: null, createdAt: { lte: new Date(Date.now() - STAGING_TIMEOUT_MS) } };
    const candidates = await this.prisma.driveFile.findMany({ where, take: 20, orderBy: { createdAt: "asc" } });
    for (const file of candidates) {
      const result = await this.fail(file, null, "上传中断，请重新上传", where);
      if (result.count) await this.cleanup(`${this.path(file.id)}.input`);
    }
  }

  async expireDraftUploads(now = new Date()) {
    if (!this.retentionMs) return;
    const expired = { lte: now };
    const unattached: Prisma.DriveFileWhereInput = {
      status: "READY", reviewStatus: "PUBLISHED", shared: false, draftExpiresAt: expired,
      posts: { none: {} }, comments: { none: {} }, messages: { none: {} },
    };
    const candidates = await this.prisma.driveFile.findMany({
      where: { OR: [unattached, { status: "DELETED", draftExpiresAt: expired }] },
      take: 15, orderBy: [{ draftExpiresAt: "asc" }, { id: "asc" }], select: { id: true },
    });
    for (const { id } of candidates) {
      const key = await this.prisma.$transaction(async (tx) => {
        // Every attachment write of a new reference locks this same file row.
        // A successful attach transaction clears expiry before releasing it.
        await tx.$queryRaw`SELECT id FROM drive_file WHERE id = ${id} FOR UPDATE`;
        const file = await tx.driveFile.findFirst({
          where: { id, OR: [unattached, { status: "DELETED", draftExpiresAt: expired }] },
          select: { id: true, status: true, storageKey: true, communityId: true, moderationId: true },
        });
        if (!file) return;
        const storageKey = draftStorageKey(id, file.storageKey);
        if (file.status === "READY") {
          // Cloud/theme backgrounds must be shared; these checks also protect
          // legacy pointers and doodle provenance if the model evolves.
          const community = await tx.community.findUnique({ where: { id: file.communityId }, select: { theme: true } });
          const theme = community?.theme as { backgroundFileId?: string } | null;
          const hasCopy = await tx.driveFile.findFirst({ where: { copiedFromId: id }, select: { id: true } });
          const target = await tx.moderationTarget.findFirst({
            where: { targetId: file.moderationId, targetType: { in: ["FILE", "COMMENT_ATTACHMENT"] } },
            select: { id: true, status: true, source: true, latestAiId: true },
          });
          if (theme?.backgroundFileId === id || hasCopy || (target && (target.status !== "PASS" || target.source === "MANUAL")) || !storageKey) {
            await tx.driveFile.update({ where: { id }, data: { draftExpiresAt: null } });
            return;
          }
          await tx.driveFile.update({ where: { id }, data: { status: "DELETED", reviewStatus: "DELETED" } });
          if (target) {
            await tx.moderationTarget.update({ where: { id: target.id }, data: { status: "DELETE", source: "RULE" } });
            await tx.moderationRecord.create({ data: { moderationId: target.id, result: "DELETE", source: "RULE",
              reason: "未引用的临时上传保留期已满", aiReviewResultId: target.latestAiId } });
          }
        }
        return storageKey;
      }, { isolationLevel: "Serializable" });

      // Keep the deadline on a tombstone until unlink succeeds. On process
      // exit or an I/O failure a later sweep retries without repeating audit.
      if (key && await this.cleanup(this.path(key))) {
        await this.prisma.driveFile.updateMany({ where: { id, status: "DELETED", draftExpiresAt: expired }, data: { draftExpiresAt: null } });
      }
    }
  }

  private fail(file: DriveFile, lease: string | null, error: string, where: Prisma.DriveFileWhereInput = {}) {
    return this.prisma.$transaction(async (tx) => {
      if (file.shared) await lockDrive(tx, file.communityId);
      const result = await tx.driveFile.updateMany({
        where: { ...where, id: file.id, status: "PROCESSING", processingLease: lease },
        data: { status: "FAILED", processingLease: null, leaseExpiresAt: null, error: error.slice(0, 255) },
      });
      if (file.shared && result.count) await tx.driveEntry.updateMany({ where: { fileId: file.id }, data: { nameKey: null } });
      return result;
    }, file.shared ? DRIVE_TRANSACTION : undefined);
  }

  private async cleanup(path: string) {
    return rm(path, { force: true }).then(() => true, (error: unknown) => {
      this.logger.warn(error instanceof Error ? error.message : "媒体临时文件清理失败");
      return false;
    });
  }

  async attachable(tx: Prisma.TransactionClient, ids: string[], communityId: number, uploaderId: number, existing: string[] = []) {
    if (!ids.length) return [];
    const files = await tx.driveFile.findMany({ where: { id: { in: ids }, communityId } });
    const map = new Map(files.map((file) => [file.id, file]));
    if (map.size !== ids.length) throw new BadRequestException("附件不存在、尚未就绪或不属于当前社区");
    const added = files.filter((file) => !existing.includes(file.id));
    if (added.some((file) => file.decorationAsset)) throw new BadRequestException("装修素材不能用作附件");
    if (added.some((file) => file.kind === "FILE" && !file.shared)) {
      throw new BadRequestException("普通文件必须从社区云盘引用");
    }
    if (added.some((file) => file.status !== "READY" || (file.reviewStatus !== "PUBLISHED" && file.reviewStatus !== "PENDING"))) {
      throw new BadRequestException("附件未就绪或不可引用");
    }
    if (added.some((file) => (file.reviewStatus !== "PUBLISHED" || !file.shared) && file.uploaderId !== uploaderId)) {
      throw new ForbiddenException("不能引用其他用户的未公开附件");
    }
    if (tx !== this.prisma && added.length) {
      const newIds = added.map(({ id }) => id);
      // Locking reads see the current state even if an earlier non-locking
      // query initialized a MySQL REPEATABLE READ snapshot.
      const current = await tx.$queryRaw<Array<{
        id: string; status: string; review_status: string; shared: number | boolean; uploader_id: number; kind: string;
      }>>(Prisma.sql`SELECT id, status, review_status, shared, uploader_id, kind FROM drive_file
        WHERE id IN (${Prisma.join(newIds)}) AND community_id = ${communityId} ORDER BY id FOR UPDATE`);
      if (current.length !== added.length || current.some((file) => file.status !== "READY" || !["PUBLISHED", "PENDING"].includes(file.review_status))) {
        throw new BadRequestException("附件未就绪或不可引用");
      }
      if (current.some((file) => (file.review_status !== "PUBLISHED" || !file.shared) && file.uploader_id !== uploaderId)) {
        throw new ForbiddenException("不能引用其他用户的未公开附件");
      }
      if (current.some((file) => file.kind === "FILE" && !file.shared)) {
        throw new BadRequestException("普通文件必须从社区云盘引用");
      }
      await tx.driveFile.updateMany({ where: { id: { in: newIds }, draftExpiresAt: { not: null } }, data: { draftExpiresAt: null } });
    }
    return ids.map((id) => map.get(id)!);
  }

  async list(communityId: number, query: PaginationQueryDto, user?: AuthUser, manage = false) {
    if (manage && user) await this.permissions.assertCanManageCommunity(user, communityId);
    else await this.permissions.assertCanReadCommunity(user, communityId);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId, shared: true, status: "READY" as const, reviewStatus: "PUBLISHED" as const };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.driveFile.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      this.prisma.driveFile.count({ where }),
    ]);
    const authors = await this.prisma.user.findMany({ where: { id: { in: items.map(({ uploaderId }) => uploaderId) } },
      select: { id: true, username: true, displayName: true, avatarUrl: true } });
    const byId = new Map(authors.map((author) => [author.id, author]));
    return { items: items.map((item) => ({ ...this.describe(item), uploader: byId.get(item.uploaderId) })), total, page, pageSize };
  }

  async inspect(user: AuthUser, id: string) {
    return this.describe(await this.authorizedFile(user, id));
  }

  async inspectDecorationUpload(user: AuthUser, communityId: number, id: string) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const file = await this.prisma.driveFile.findFirst({ where: { id, communityId, decorationAsset: true } });
    if (!file) throw new NotFoundException("装修素材不存在");
    return this.describeDecorationUpload(file);
  }

  describeDecorationUpload(file: Pick<DriveFile, "id" | "name" | "kind" | "status" | "error">): DecorationUpload {
    const { id, name, kind, status, error } = file;
    if (status === "DELETED" || (kind !== "IMAGE" && kind !== "VIDEO")) throw new NotFoundException("装修素材不存在");
    return { id, name, kind, status, error };
  }

  async remove(user: AuthUser, id: string) {
    const file = await this.authorizedFile(user, id);
    if (file.uploaderId !== user.sub) await this.permissions.assertCanManageCommunity(user, file.communityId);
    const removed = await this.prisma.$transaction(async (tx) => {
      if (file.shared) {
        await lockDrive(tx, file.communityId);
        await this.permissions.assertCanReadCommunity(user, file.communityId, tx);
        if (file.uploaderId !== user.sub) await this.permissions.assertCanManageCommunity(user, file.communityId, tx);
      }
      const current = await tx.driveFile.findUnique({ where: { id, status: { not: "DELETED" } } });
      if (!current) throw new NotFoundException("文件不存在");
      if (current.status === "PROCESSING") throw new ConflictException("文件正在处理中");
      await this.removeStoredFile(tx, user, current);
      return current;
    }, file.shared ? DRIVE_TRANSACTION : { isolationLevel: "Serializable" });
    await this.afterRemoval(removed);
    return null;
  }

  async removeStoredFile(tx: Prisma.TransactionClient, user: AuthUser, file: DriveFile) {
    await tx.driveFile.update({ where: { id: file.id },
      data: { status: "DELETED", reviewStatus: "DELETED", draftExpiresAt: file.shared ? new Date() : null } });
    if (file.shared) await tx.driveEntry.updateMany({ where: { fileId: file.id }, data: { removedAt: new Date(), nameKey: null } });
    const target = await tx.moderationTarget.findFirst({ where: { targetId: file.moderationId, targetType: { in: ["FILE", "COMMENT_ATTACHMENT"] } } });
    if (target) {
      await tx.moderationTarget.update({ where: { id: target.id }, data: { status: "DELETE", source: "MANUAL" } });
      await tx.moderationRecord.create({ data: { moderationId: target.id, result: "DELETE", source: "MANUAL",
        reason: file.uploaderId === user.sub ? "上传者删除" : "管理员删除", reviewerId: user.sub,
        reviewedAt: new Date(), aiReviewResultId: target.latestAiId } });
    }
    await tx.auditLog.create({ data: { actorId: user.sub, communityId: file.communityId, action: "DELETE_FILE", details: { id: file.id } } });
  }

  async afterRemoval(file: DriveFile) {
    this.notifyAttachmentChange(file.moderationId);
    await this.clearRemovedStorage(file);
  }

  async clearRemovedStorage(file: DriveFile) {
    const paths = [this.storagePath(file)];
    if (file.shared) {
      paths.push(`${this.path(file.id)}.input`);
      if (file.processingLease) paths.push(this.path(`${file.id}-${file.processingLease}`));
    }
    const cleaned = await Promise.all(paths.map(path => this.cleanup(path)));
    if (file.shared && cleaned.every(Boolean)) await this.prisma.driveFile.updateMany({
      where: { id: file.id, status: "DELETED" }, data: { draftExpiresAt: null },
    });
  }

  async retryDriveCleanup() {
    const files = await this.prisma.driveFile.findMany({ where: { shared: true, status: "DELETED", draftExpiresAt: { not: null } },
      take: 15, orderBy: [{ draftExpiresAt: "asc" }, { id: "asc" }] });
    for (const file of files) await this.clearRemovedStorage(file);
  }

  notifyAttachmentChange(moderationId: number) {
    this.events.emit("attachment.changed", moderationId);
  }

  async downloadable(user: AuthUser | undefined, id: string) {
    if (!user) return this.publicContent(id);
    const file = await this.authorizedFile(user, id).catch((error) => {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) return null;
      throw error;
    });
    if (!file) return this.publicContent(id, undefined, user);
    await this.permissions.assertCanReadCommunity(user, file.communityId);
    if (file.status !== "READY" || file.reviewStatus !== "PUBLISHED") throw new NotFoundException("文件不可用");
    return { file, path: this.storagePath(file) };
  }

  private async authorizedFile(user: AuthUser, id: string) {
    const file = await this.prisma.driveFile.findUnique({ where: { id } });
    if (!file || file.status === "DELETED") throw new NotFoundException("文件不存在");
    if (!file.shared && await this.permissions.canManageCommunity(user, file.communityId)) return file;
    if (file.decorationAsset) throw new NotFoundException("文件不存在");
    await this.permissions.assertCanReadCommunity(user, file.communityId);
    if (file.uploaderId === user.sub || await this.permissions.canManageCommunity(user, file.communityId)) return file;
    if (!file.shared || file.reviewStatus !== "PUBLISHED") throw new NotFoundException("文件不存在");
    await this.permissions.assertCanAccessSharedFiles(user, file.communityId);
    return file;
  }

  async channelContent(channelId: number, id: string) {
    const file = await this.prisma.driveFile.findFirst({
      where: { id, status: "READY", reviewStatus: "PUBLISHED", messages: { some: { message: { channelId, status: "PUBLISHED" } } } },
    });
    if (!file) throw new NotFoundException("频道附件不存在或不可用");
    return { file, path: this.storagePath(file) };
  }

  async contentAccess(user: AuthUser, id: string, manage = false) {
    if (manage) {
      const file = await this.prisma.driveFile.findFirst({ where: { id, OR: [{ shared: true }, { decorationAsset: true }], status: "READY", reviewStatus: "PUBLISHED" } });
      if (!file) throw new NotFoundException("文件不存在或不可访问");
      await this.permissions.assertCanManageCommunity(user, file.communityId);
      return { url: this.preview(file, user).url };
    }
    await this.publicContent(id, undefined, user);
    const ticket = this.jwt.sign({ fileId: id, sessionId: user.sessionId }, { audience: "community-file", expiresIn: "2h" });
    return { url: `${FILE_ROUTE}/${id}/content?ticket=${ticket}` };
  }

  async publicContent(id: string, ticket?: string, user?: AuthUser, explicitDownload = false) {
    if (ticket) {
      const claims = await this.jwt.verifyAsync<{ fileId: string; sessionId: string; aud: string }>(ticket,
        { audience: ["file-preview", "community-file"] })
        .catch(() => null);
      if (claims?.fileId === id) {
        const session = await this.prisma.authSession.findFirst({
          where: { id: claims.sessionId, revokedAt: null, expiresAt: { gt: new Date() }, user: { status: "ACTIVE" } },
          include: { user: { select: { role: true, username: true } } },
        });
        if (session) {
          user = { sub: session.userId, sessionId: session.id, ...session.user };
          if (claims.aud === "file-preview") {
            const file = await this.prisma.driveFile.findFirst({ where: { id, status: "READY" } });
            if (file?.shared && (explicitDownload || file.kind === "FILE")) throw new ForbiddenException("管理预览地址不能下载云盘文件");
            if (file && await this.permissions.canManageCommunity(user, file.communityId)) return { file, path: this.storagePath(file), user };
            throw new NotFoundException("文件不存在或不可访问");
          }
        }
      }
    }
    const file = await this.prisma.driveFile.findFirst({
      where: { id, status: "READY", reviewStatus: "PUBLISHED",
        community: this.permissions.contentScope(user),
        OR: [{ decorationAsset: true }, { decorationAsset: false, OR: user ? [...visibleFile, { uploaderId: user.sub }] : visibleFile }] },
    });
    if (!file) throw new NotFoundException("文件不存在或不可访问");
    if (file.decorationAsset) {
      const published = await this.prisma.communityDecoration.findUnique({
        where: { communityId: file.communityId }, select: { currentVersion: { select: { document: true } } },
      });
      if (!user || !decorationUsesAsset(published?.currentVersion?.document, id, await this.permissions.canManageCommunity(user, file.communityId))) {
        throw new NotFoundException("文件不存在或不可访问");
      }
    }
    return { file, path: this.storagePath(file), user };
  }

  async reusableDoodles(communityId: number, query: PaginationQueryDto, user?: AuthUser) {
    await this.permissions.assertCanReadCommunity(user, communityId);
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.DriveFileWhereInput = {
      communityId, status: "READY", reviewStatus: "PUBLISHED", doodle: true, reusable: true, OR: visibleFile,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.driveFile.findMany({ where, skip, take: pageSize, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      this.prisma.driveFile.count({ where }),
    ]);
    return { items: items.map((file) => this.describe(file)), total, page, pageSize };
  }

  async duplicateDoodle(user: AuthUser, id: string) {
    const { file, path } = await this.publicContent(id, undefined, user);
    if (!file.doodle || !file.reusable) throw new ForbiddenException("该涂鸦未开放复用");
    const community = await this.prisma.community.findFirst({ where: { id: file.communityId, status: "NORMAL" } });
    if (!community) throw new ForbiddenException("社区当前不可上传文件");
    const copiedId = randomUUID();
    const target = this.path(copiedId);
    await copyFile(path, target);
    try {
      const copy = await this.prisma.driveFile.create({
        data: { id: copiedId, uploaderId: user.sub, communityId: file.communityId, name: file.name, kind: file.kind,
          size: file.size, mimeType: file.mimeType, status: "READY", reviewStatus: "PUBLISHED", doodle: true, copiedFromId: id },
      });
      return this.describe(copy);
    } catch (error) {
      await rm(target, { force: true });
      throw error;
    }
  }

  preview(file: DriveFile, user: AuthUser) {
    const ticket = this.jwt.sign({ fileId: file.id, sessionId: user.sessionId }, { audience: "file-preview", expiresIn: "5m" });
    return attachmentData(file, `${FILE_ROUTE}/${file.id}/content?ticket=${ticket}`);
  }

  describe(file: DriveFile) {
    return {
      ...attachmentData(file), communityId: file.communityId, uploaderId: file.uploaderId,
      status: file.status, reviewStatus: file.reviewStatus, moderationId: file.moderationId, shared: file.shared, error: file.error, createdAt: file.createdAt,
      downloadUrl: `${FILE_ROUTE}/${file.id}/download`,
    };
  }

  private storagePath(file: Pick<DriveFile, "id" | "storageKey">) {
    return this.path(file.storageKey ?? file.id);
  }

  private path(id: string) {
    return resolve(this.directory, id);
  }
}
