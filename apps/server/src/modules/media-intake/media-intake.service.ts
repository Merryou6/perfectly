import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from "@nestjs/common";
import type { DriveFile } from "../../generated/prisma/client";
import type { AuthUser } from "../auth/current-user.decorator";
import { FileService, type FileReviewType, type MediaEvidence } from "../file/file.service";
import { ModerationService } from "../moderation/moderation.service";

const CONCURRENT_JOBS = 2;

@Injectable()
export class MediaIntakeService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MediaIntakeService.name);
  private readonly running = new Set<Promise<unknown>>();
  private poll?: Promise<void>;
  private timer?: NodeJS.Timeout;
  private closed = false;
  private nextSweep = 0;
  private nextDraftSweep = 0;

  constructor(private readonly files: FileService, private readonly moderation: ModerationService) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => this.wake(), 1000);
    this.timer.unref();
    this.wake();
  }

  async onModuleDestroy() {
    this.closed = true;
    if (this.timer) clearInterval(this.timer);
    await this.poll;
    await Promise.allSettled(this.running);
  }

  async upload(user: AuthUser, communityId: number, shared: boolean, upload: Parameters<FileService["stage"]>[3],
    options: { doodle: boolean; reusable: boolean; originalId?: string; reviewType: FileReviewType; folderId?: string; uploadId?: string; decorationAsset?: boolean }) {
    const job = await this.files.stage(user, communityId, shared, upload, options);
    if (job.lease) return this.files.completeUpload(job.file, job.lease, this.review, true);
    this.wake();
    return this.files.describe(job.file);
  }

  async uploadDecoration(user: AuthUser, communityId: number, upload: Parameters<FileService["stage"]>[3], uploadId?: string) {
    const file = await this.upload(user, communityId, false, upload, {
      doodle: false, reusable: false, reviewType: "FILE", decorationAsset: true, uploadId,
    });
    return this.files.describeDecorationUpload(file);
  }

  decorationStatus(user: AuthUser, communityId: number, id: string) {
    return this.files.inspectDecorationUpload(user, communityId, id);
  }

  private wake() {
    if (this.closed || this.poll) return;
    this.poll = this.drain().catch((error: unknown) => this.logFailure(error)).finally(() => {
      this.poll = undefined;
    });
  }

  private async drain() {
    if (Date.now() >= this.nextSweep) {
      await this.files.expireAbandonedStaging();
      this.nextSweep = Date.now() + 20_000;
    }
    if (Date.now() >= this.nextDraftSweep) {
      this.nextDraftSweep = Date.now() + 60_000;
      await this.files.expireDraftUploads().catch((error: unknown) => this.logFailure(error));
      await this.files.retryDriveCleanup().catch((error: unknown) => this.logFailure(error));
    }
    while (!this.closed && this.running.size < CONCURRENT_JOBS) {
      const job = await this.files.claim();
      if (!job) return;
      const task = this.files.completeUpload(job.file, job.lease, this.review)
        .catch((error: unknown) => this.logFailure(error))
        .finally(() => { this.running.delete(task); });
      this.running.add(task);
    }
  }

  private readonly review = async (file: DriveFile, evidence: MediaEvidence) => {
    const ref = {
      targetType: file.reviewType === "COMMENT_ATTACHMENT" ? "COMMENT_ATTACHMENT" as const : "FILE" as const,
      targetId: file.moderationId, communityId: file.communityId, sectionId: null, authorId: file.uploaderId,
    };
    const decision = await this.moderation.evaluate(ref, {
      title: file.name, body: file.mimeType, imageDataUrl: evidence.imageDataUrl,
      audio: evidence.audioPath ? { path: evidence.audioPath, name: file.name, mimeType: file.mimeType } : undefined,
    }, "CLOUD");
    return {
      status: this.moderation.contentStatus(decision),
      reason: decision.reason,
      record: (tx: Parameters<ModerationService["record"]>[0], capacityRejected: boolean, rejected: DriveFile[]) =>
        this.moderation.recordDriveIntake(tx, ref, decision, capacityRejected, rejected),
    };
  };

  private logFailure(error: unknown) {
    this.logger.error("异步媒体任务执行失败", error instanceof Error ? error.stack : undefined);
  }
}
