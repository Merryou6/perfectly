import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { promisify } from "node:util";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import type { DriveFile, PostStatus, Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";

const run = promisify(execFile);
const FILE_ROUTE = "/api/v1/files";
export const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
const publicComment: Prisma.CommentWhereInput = {
  status: "PUBLISHED",
  OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }],
  post: { status: "PUBLISHED" },
};

interface Upload {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

export type FileReviewType = "FILE" | "COMMENT_ATTACHMENT";
type MediaEvidence = { imageDataUrl?: string; audioPath?: string };
type UploadReview = (file: DriveFile, evidence: MediaEvidence) =>
  Promise<{ status: PostStatus; record(tx: Prisma.TransactionClient): Promise<void> }>;

const LEASE_MS = 4 * 60_000;
const STAGING_TIMEOUT_MS = 3 * 60_000;

const formats = [
  { extensions: [".png"], mimes: ["image/png"], kind: "IMAGE", matches: (b: Buffer) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) },
  { extensions: [".jpg", ".jpeg"], mimes: ["image/jpeg"], kind: "IMAGE", matches: (b: Buffer) => b.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) },
  { extensions: [".gif"], mimes: ["image/gif"], kind: "IMAGE", matches: (b: Buffer) => /^GIF8[79]a/.test(b.toString("ascii", 0, 6)) },
  { extensions: [".webp"], mimes: ["image/webp"], kind: "IMAGE", matches: (b: Buffer) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP" },
  { extensions: [".mp4", ".mov", ".m4v"], mimes: ["video/mp4", "video/quicktime", "video/x-m4v"], kind: "VIDEO", matches: (b: Buffer) => b.toString("ascii", 4, 8) === "ftyp" },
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
    available, name: file.name, mimeType: file.mimeType,
    size: file.size, duration: file.duration ?? undefined,
    doodle: file.doodle, reusable: file.doodle && file.reusable, copiedFromId: file.copiedFromId,
  };
}

@Injectable()
export class FileService {
  private readonly directory: string;
  private readonly logger = new Logger(FileService.name);

  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly config: ConfigService, private readonly jwt: JwtService,
  ) {
    this.directory = resolve(config.get("UPLOAD_DIR", "../../.local/uploads"));
  }

  async stage(user: AuthUser, communityId: number, shared: boolean, upload: Upload | undefined,
    options: { doodle: boolean; reusable: boolean; reviewType: FileReviewType }) {
    const { doodle, reusable, reviewType } = options;
    if (!upload?.buffer.length || upload.size > MAX_UPLOAD_BYTES) {
      throw new BadRequestException("请上传非空文件，单文件最大 64 MiB");
    }
    const community = await this.prisma.community.findUnique({ where: { id: communityId } });
    if (!community) throw new NotFoundException("社区不存在");
    if (community.status !== "NORMAL") throw new ForbiddenException("社区当前不可上传文件");
    if (shared) await this.permissions.assertCanAccessSharedFiles(user, communityId);
    const name = upload.originalname.split(/[\\/]/).pop()?.replace(/[\x00-\x1f\x7f]/g, "") ?? "";
    if (!name || name.length > 255) throw new BadRequestException("文件名长度不合法");
    const extension = extname(name).toLowerCase();
    const format = formats.find((entry) =>
      (entry.extensions as readonly string[]).includes(extension)
      && (entry.mimes as readonly string[]).includes(upload.mimetype) && entry.matches(upload.buffer),
    );
    if (!format) throw new BadRequestException("文件类型不受支持，或扩展名、MIME 与文件内容不一致");
    if ((doodle && format.kind !== "IMAGE") || (reusable && !doodle)) throw new BadRequestException("只有图片涂鸦支持复用");
    const media = format.kind === "VIDEO" || format.kind === "AUDIO";
    const id = randomUUID();
    const input = `${this.path(id)}.input`;
    let staged: DriveFile | undefined;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      staged = await this.prisma.driveFile.create({
        data: { id, communityId, uploaderId: user.sub, name, mimeType: upload.mimetype,
          kind: format.kind, size: upload.size, status: "PROCESSING", reviewStatus: "PENDING", shared, doodle, reusable },
      });
      await writeFile(input, upload.buffer, { mode: 0o600, flag: "wx" });
      const lease = media ? undefined : randomUUID();
      const file = await this.prisma.driveFile.update({
        where: { id, status: "PROCESSING" },
        data: { reviewType, processingLease: lease, leaseExpiresAt: lease ? new Date(Date.now() + LEASE_MS) : undefined },
      });
      return { file, lease };
    } catch (error) {
      if (staged) await this.fail(id, null, "接收文件失败，请重新上传");
      await rm(input, { force: true });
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
    const still = `${path}.jpg`;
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
      let imageDataUrl: string | undefined;
      if (this.config.get("AI_VISION_ENABLED") === "true") {
        if (kind === "IMAGE" && size <= 4 * 1024 * 1024) {
          imageDataUrl = `data:${mimeType};base64,${(await readFile(path)).toString("base64")}`;
        } else if (kind === "VIDEO") {
          const frame = await run(this.config.get("FFMPEG_PATH", "ffmpeg"), [
            "-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", path, "-frames:v", "1", "-vf", "scale=480:-2", still,
          ], { timeout: 5000, maxBuffer: 256_000 }).then(() => readFile(still)).catch(() => undefined);
          if (frame && frame.length <= 512_000) imageDataUrl = `data:image/jpeg;base64,${frame.toString("base64")}`;
        }
      }
      const result = await review({ ...staged, mimeType, kind }, { imageDataUrl, audioPath: kind === "AUDIO" ? path : undefined });
      const file = await this.prisma.$transaction(async (tx) => {
        const completed = await tx.driveFile.update({
          where: { id, status: "PROCESSING", processingLease: lease },
          data: { status: "READY", reviewStatus: result.status, storageKey, size, kind, mimeType, duration,
            processingLease: null, leaseExpiresAt: null },
        });
        await result.record(tx);
        return completed;
      });
      await this.cleanup(input);
      return this.describe(file);
    } catch (error) {
      const message = error instanceof BadRequestException ? error.message : "文件处理失败，请检查格式或重新上传";
      const file = await this.prisma.driveFile.findUniqueOrThrow({ where: { id } });
      if (file.storageKey === storageKey) return this.describe(file);
      const failed = await this.fail(id, lease, message);
      await this.cleanup(path);
      if (failed.count) await this.cleanup(input);
      if (error instanceof BadRequestException && propagateInputError) throw error;
      return this.describe(failed.count ? await this.prisma.driveFile.findUniqueOrThrow({ where: { id } }) : file);
    } finally {
      await this.cleanup(still);
    }
  }

  async expireAbandonedStaging() {
    const where = { status: "PROCESSING" as const, reviewType: null, createdAt: { lte: new Date(Date.now() - STAGING_TIMEOUT_MS) } };
    const candidates = await this.prisma.driveFile.findMany({ where, take: 20, orderBy: { createdAt: "asc" }, select: { id: true } });
    for (const { id } of candidates) {
      const result = await this.prisma.driveFile.updateMany({
        where: { id, ...where }, data: { status: "FAILED", error: "上传中断，请重新上传" },
      });
      if (result.count) await this.cleanup(`${this.path(id)}.input`);
    }
  }

  private fail(id: string, lease: string | null, error: string) {
    return this.prisma.driveFile.updateMany({
      where: { id, status: "PROCESSING", processingLease: lease },
      data: { status: "FAILED", processingLease: null, leaseExpiresAt: null, error: error.slice(0, 255) },
    });
  }

  private async cleanup(path: string) {
    await rm(path, { force: true }).catch((error: unknown) => {
      this.logger.warn(error instanceof Error ? error.message : "媒体临时文件清理失败");
    });
  }

  async attachable(tx: Prisma.TransactionClient, ids: string[], communityId: number, uploaderId: number, existing: string[] = []) {
    if (!ids.length) return [];
    const files = await tx.driveFile.findMany({ where: { id: { in: ids }, communityId } });
    const map = new Map(files.map((file) => [file.id, file]));
    if (map.size !== ids.length) throw new BadRequestException("附件不存在、尚未就绪或不属于当前社区");
    const added = files.filter((file) => !existing.includes(file.id));
    if (added.some((file) => file.status !== "READY" || (file.reviewStatus !== "PUBLISHED" && file.reviewStatus !== "PENDING"))) {
      throw new BadRequestException("附件未就绪或不可引用");
    }
    if (added.some((file) => (file.reviewStatus !== "PUBLISHED" || !file.shared) && file.uploaderId !== uploaderId)) {
      throw new ForbiddenException("不能引用其他用户的未公开附件");
    }
    return ids.map((id) => map.get(id)!);
  }

  async list(communityId: number, query: PaginationQueryDto) {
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

  async remove(user: AuthUser, id: string) {
    const file = await this.authorizedFile(user, id);
    if (file.uploaderId !== user.sub) await this.permissions.assertCanManageCommunity(user, file.communityId);
    if (file.status === "PROCESSING") throw new ConflictException("文件正在处理中");
    await this.prisma.$transaction(async (tx) => {
      const removed = await tx.driveFile.updateMany({ where: { id, status: { not: "DELETED" } }, data: { status: "DELETED", reviewStatus: "DELETED" } });
      if (!removed.count) throw new NotFoundException("文件不存在");
      const target = await tx.moderationTarget.findFirst({ where: { targetId: file.moderationId, targetType: { in: ["FILE", "COMMENT_ATTACHMENT"] } } });
      if (target) {
        await tx.moderationTarget.update({ where: { id: target.id }, data: { status: "DELETE", source: "MANUAL" } });
        await tx.moderationRecord.create({
          data: { moderationId: target.id, result: "DELETE", source: "MANUAL", reason: file.uploaderId === user.sub ? "上传者删除" : "管理员删除",
            reviewerId: user.sub, reviewedAt: new Date(), aiReviewResultId: target.latestAiId },
        });
      }
      await tx.auditLog.create({ data: { actorId: user.sub, communityId: file.communityId, action: "DELETE_FILE", details: { id } } });
      const community = await tx.community.findUnique({ where: { id: file.communityId }, select: { theme: true } });
      const theme = community?.theme as { backgroundFileId?: string } | null;
      if (theme?.backgroundFileId === id) {
        await tx.community.update({ where: { id: file.communityId }, data: { theme: { ...theme, backgroundFileId: null } } });
      }
    }, { isolationLevel: "Serializable" });
    await this.cleanup(this.storagePath(file));
    return null;
  }

  async downloadable(user: AuthUser | undefined, id: string) {
    if (!user) return this.publicContent(id);
    const file = await this.authorizedFile(user, id).catch((error) => {
      if (error instanceof NotFoundException || error instanceof ForbiddenException) return null;
      throw error;
    });
    if (!file) return this.publicContent(id);
    if (file.status !== "READY" || file.reviewStatus !== "PUBLISHED") throw new NotFoundException("文件不可用");
    return { file, path: this.storagePath(file) };
  }

  private async authorizedFile(user: AuthUser, id: string) {
    const file = await this.prisma.driveFile.findUnique({ where: { id } });
    if (!file || file.status === "DELETED") throw new NotFoundException("文件不存在");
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

  async publicContent(id: string, ticket?: string) {
    let file = await this.prisma.driveFile.findFirst({
      where: { id, status: "READY", reviewStatus: "PUBLISHED", OR: [
        { shared: true },
        { posts: { some: { post: { status: "PUBLISHED" } } } },
        { comments: { some: { comment: publicComment } } },
      ] },
    });
    if (!file && ticket) {
      const claims = await this.jwt.verifyAsync<{ fileId: string; sessionId: string }>(ticket, { audience: "file-preview" })
        .catch(() => null);
      if (claims?.fileId === id) {
        const session = await this.prisma.authSession.findFirst({
          where: { id: claims.sessionId, revokedAt: null, expiresAt: { gt: new Date() }, user: { status: "ACTIVE" } },
          include: { user: { select: { role: true, username: true } } },
        });
        const candidate = await this.prisma.driveFile.findFirst({ where: { id, status: "READY" } });
        if (session && candidate && await this.permissions.canManageCommunity({
          sub: session.userId, sessionId: session.id, ...session.user,
        }, candidate.communityId)) file = candidate;
      }
    }
    if (!file) throw new NotFoundException("文件不存在或不可公开访问");
    return { file, path: this.storagePath(file) };
  }

  async duplicateDoodle(user: AuthUser, id: string) {
    const { file, path } = await this.publicContent(id);
    if (!file.doodle || !file.reusable) throw new ForbiddenException("该涂鸦未开放复用");
    const community = await this.prisma.community.findFirst({ where: { id: file.communityId, status: "NORMAL" } });
    if (!community) throw new ForbiddenException("社区当前不可上传文件");
    const copiedId = randomUUID();
    const target = this.path(copiedId);
    await copyFile(path, target);
    try {
      const copy = await this.prisma.$transaction(async (tx) => {
        const result = await tx.driveFile.create({
          data: { id: copiedId, uploaderId: user.sub, communityId: file.communityId, name: file.name, kind: file.kind,
            size: file.size, mimeType: file.mimeType, status: "READY", reviewStatus: "PUBLISHED", doodle: true, copiedFromId: id },
        });
        const target = await tx.moderationTarget.create({
          data: { targetId: result.moderationId, targetType: "FILE", communityId: file.communityId,
            authorId: user.sub, status: "PASS", source: "RULE", hitRules: [] },
        });
        await tx.moderationRecord.create({ data: { moderationId: target.id, result: "PASS", source: "RULE", reason: "复用已审核的公开涂鸦" } });
        return result;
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

  private storagePath(file: DriveFile) {
    return this.path(file.storageKey ?? file.id);
  }

  private path(id: string) {
    return resolve(this.directory, id);
  }
}
