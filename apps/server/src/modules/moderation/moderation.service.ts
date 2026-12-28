import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { EventEmitter } from "node:events";
import { activeModerationRules, assembleModerationPrompt, type MatchedModerationRule, type ModerationMode, type ModerationPolicyScope,
  type ModerationPreviewInput, type ModerationPreviewResult, type ModerationRisk, type ModerationRule } from "@perfectly/contracts/moderation-policy";
import { PermissionService } from "../../common/permissions/permission.service";
import { dateRange, pagination } from "../../common/query";
import { Prisma, type AiReviewResult, type DriveFile } from "../../generated/prisma/client";
import type { ModerationSource, ModerationTargetType, ModerationVerdict } from "../../generated/prisma/enums";
import { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, AiService } from "../ai/ai.service";
import { HookService } from "../hooks/hook.service";
import { lockPost } from "../posts/post-lock";
import type { AuthUser } from "../auth/current-user.decorator";
import { FileService } from "../file/file.service";
import { DRIVE_CAPACITY_REASON, DRIVE_TRANSACTION, lockDrive } from "../file/drive-storage";
import type { ModerationPolicyDto, ModerationQueryDto, ReviewDto, SensitiveWordDto } from "./moderation.dto";

const statusByVerdict = { PASS: "PUBLISHED", PENDING: "PENDING", HIDE: "HIDDEN", DELETE: "DELETED" } as const;
const withAi = { latestAi: true } as const;
type Target = Prisma.ModerationTargetGetPayload<{ include: typeof withAi }>;
type ContentRef = { targetType: "POST" | "COMMENT" | "CHANNEL_MESSAGE" | "FILE" | "COMMENT_ATTACHMENT"; targetId: number; communityId: number; sectionId: number | null; authorId: number };
type AiData = Omit<Prisma.AiReviewResultUncheckedCreateInput, "moderationId" | "targetType" | "targetId">;
type Decision = { verdict: ModerationVerdict; source: ModerationSource; reason: string; hitRules: string[]; ai?: AiData };
type ReviewInput = {
  title?: string | null;
  body?: string | null;
  attachments?: string[];
  activityText?: string[];
  imageDataUrl?: string;
  audio?: Parameters<AiService["transcribe"]>[0];
  directMedia?: DriveFile[];
};
const defaults = { aiEnabled: true, mode: "MODEL", modelRules: null, lowRisk: "PASS", mediumRisk: "PENDING", onFailure: "PASS" } as const;

function readModelRules(value: Prisma.JsonValue | undefined): ModerationRule[] {
  return Array.isArray(value) ? value as unknown as ModerationRule[] : [];
}

function modeOf(policy: { mode?: ModerationMode; aiEnabled: boolean }): ModerationMode {
  return policy.mode ?? (policy.aiEnabled ? "MODEL" : "PASS");
}

function riskAction(config: { lowRisk?: string; mediumRisk: string }, risk: ModerationRisk) {
  return risk === "HIGH" || (risk === "MEDIUM" ? config.mediumRisk !== "PASS" : config.lowRisk === "PENDING") ? "REVIEW" : "PASS";
}

function normalize(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{Z}\p{Cf}\s]+/gu, "");
}

function clampChars(value: string, max: number) {
  const trimmed = value.trim();
  return Array.from(trimmed).slice(0, max).join("");
}

function parseAi(value: unknown, active: MatchedModerationRule[]) {
  const data = value as Partial<{ riskLevel: ModerationRisk; labels: unknown[]; recommendation: string; rationale: string; matchedRuleIds: unknown }> | null;
  if (!data || !data.riskLevel || !["LOW", "MEDIUM", "HIGH"].includes(data.riskLevel)
    || !Array.isArray(data.labels) || !data.labels.every((v) => typeof v === "string")
    || typeof data.recommendation !== "string" || !data.recommendation.trim()
    || typeof data.rationale !== "string" || !data.rationale.trim()) {
    throw new AiRequestError("INVALID_OUTPUT", "模型输出未通过审核结构校验");
  }
  const ids = data.matchedRuleIds === undefined && !active.length ? [] : data.matchedRuleIds;
  if (!Array.isArray(ids) || ids.length > active.length || ids.some(id => !active.some(rule => rule.id === id))) {
    throw new AiRequestError("INVALID_OUTPUT", "模型返回了无效的审核规则编号");
  }
  const labels = (data.labels as string[]).map((v) => clampChars(v, 80)).filter(Boolean).slice(0, 20);
  const recommendation = clampChars(data.recommendation, 40);
  const rationale = clampChars(data.rationale, 1000);
  return { riskLevel: data.riskLevel, labels, recommendation, rationale,
    matchedRules: active.filter(({ id }) => ids.includes(id)) };
}

function wordMatches(text: string, rules: { id: number; word: string; action: string }[]) {
  const normalized = normalize(text);
  const hits = rules.filter((rule) => normalized.includes(normalize(rule.word)));
  const action = hits.some(rule => rule.action === "BLOCK") ? "REJECT" : hits.some(rule => rule.action === "REVISE") ? "REVISE"
    : hits.length ? "REVIEW" : null;
  return { hits, action } as const;
}

const contentSelect = {
  body: true, status: true, createdAt: true,
  author: { select: { id: true, username: true, displayName: true, avatarUrl: true } },
  attachments: { orderBy: { displayOrder: "asc" as const }, select: { file: true } },
} as const;
const contextSelect = {
  community: { select: { id: true, name: true } },
  section: { select: { id: true, name: true } },
} as const;
const commentPublicationSelect = {
  id: true, authorId: true, author: { select: { role: true } },
  post: { select: { id: true, authorId: true, postType: true } }, parent: { select: { authorId: true } },
} as const satisfies Prisma.CommentSelect;
type CommentPublication = Prisma.CommentGetPayload<{ select: typeof commentPublicationSelect }>;

@Injectable()
export class ModerationService {
  readonly events = new EventEmitter();
  private readonly logger = new Logger(ModerationService.name);
  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly ai: AiService, private readonly files: FileService, private readonly hooks: HookService,
  ) {}

  async evaluate(ref: Omit<ContentRef, "targetId">, input: ReviewInput, scope: ModerationPolicyScope = "CONTENT"): Promise<Decision> {
    const [policy, rules] = await Promise.all([
      this.findPolicy(ref.communityId, scope),
      this.activeWords(ref.communityId),
    ]);
    const configuration = policy ?? defaults;
    const text = [input.title, input.body, ...(input.attachments ?? []), ...(input.activityText ?? [])].join(" ");
    const ruleDecision = await this.applyRules(ref, text, rules);
    if (ruleDecision) return ruleDecision;
    const hitRules: string[] = [];
    const mode = modeOf(configuration);
    if (mode === "MANUAL") return { verdict: "PENDING", source: "RULE", reason: "社区设置为固定人工审核", hitRules };
    if (mode === "PASS") return { verdict: "PASS", source: "RULE", reason: "通过社区文本规则", hitRules };
    const modelRules = readModelRules(configuration.modelRules);

    const started = Date.now();
    const { imageDataUrl, audio, directMedia = [], ...textInput } = input;
    const meta = this.ai.metadata("MODERATION");
    let modelVersion: string | undefined;
    try {
      const images = imageDataUrl ? [imageDataUrl] : [];
      const speech = audio ? [await this.ai.transcribe(audio)] : [];
      for (const file of directMedia) {
        if (file.shared || file.status !== "READY" || file.reviewStatus !== "PUBLISHED") continue;
        const evidence = await this.files.moderationEvidence(file);
        if (evidence.imageDataUrl) images.push(evidence.imageDataUrl);
        if (evidence.audioPath) speech.push(await this.ai.transcribe({ path: evidence.audioPath, name: file.name, mimeType: file.mimeType }));
      }
      const transcript = speech.length ? speech.join("\n") : undefined;
      if (transcript) {
        const speechDecision = await this.applyRules(ref, `${text} ${transcript}`, rules);
        if (speechDecision) return speechDecision;
      }
      const data = parseAi(await this.ai.generate("MODERATION", assembleModerationPrompt(modelRules),
        { type: ref.targetType, ...textInput, transcript }, images.length > 1 ? images : images[0], (version) => { modelVersion = version; },
      ), activeModerationRules(modelRules));
      const verdict = riskAction(configuration, data.riskLevel) === "REVIEW" ? "PENDING" : "PASS";
      return {
        verdict, source: "AI", reason: verdict === "PASS" ? "通过 AI 风险分流" : "AI 风险分流至人工复核", hitRules,
        ai: { ...meta, modelVersion, ...data, latencyMs: Date.now() - started, status: "SUCCESS" },
      };
    } catch (error) {
      if (!(error instanceof AiRequestError)) throw error;
      if (configuration.onFailure === "BLOCK") {
        await this.prisma.auditLog.create({
          data: { actorId: ref.authorId, communityId: ref.communityId, action: "CONTENT_BLOCKED_ON_AI_FAILURE",
            details: { ...meta, status: error.status, reason: error.message, latencyMs: Date.now() - started } },
        });
        throw new BadRequestException("审核服务暂不可用，社区设置为审核恢复后才能提交");
      }
      const verdict = configuration.onFailure === "PENDING" ? "PENDING" : "PASS";
      return {
        verdict, source: "RULE", reason: "模型不可用，已执行文本规则降级", hitRules,
        ai: { ...meta, modelVersion, riskLevel: verdict === "PASS" ? "LOW" : "MEDIUM", labels: [], recommendation: verdict,
          rationale: "文本规则未命中，按社区降级策略处置", latencyMs: Date.now() - started,
          status: error.status, failureReason: error.message },
      };
    }
  }

  private async applyRules(ref: Omit<ContentRef, "targetId">, text: string, rules: { id: number; word: string; action: string }[]): Promise<Decision | null> {
    const { hits, action } = wordMatches(text, rules);
    const hitRules = hits.map(({ id }) => `敏感词规则 #${id}`);
    if (action === "REJECT" || action === "REVISE") {
      await this.prisma.auditLog.create({
        data: { actorId: ref.authorId, communityId: ref.communityId, action: "CONTENT_BLOCKED_BY_RULE",
          details: { targetType: ref.targetType, hitRules, action: action === "REJECT" ? "BLOCK" : "REVISE" } },
      });
      throw new BadRequestException(action === "REVISE" ? "请调整文字表述后重新提交" : "内容未通过文本规则，请修改后重试");
    }
    return hits.length ? { verdict: "PENDING", source: "RULE", reason: "命中文字规则，等待人工复核", hitRules } : null;
  }

  forSection(decision: Decision, reviewRequired: boolean): Decision {
    return reviewRequired && decision.verdict === "PASS"
      ? { ...decision, verdict: "PENDING", source: "RULE", reason: "分区规定需人工审核" }
      : decision;
  }

  contentStatus(decision: Decision) {
    return statusByVerdict[decision.verdict];
  }

  async record(tx: Prisma.TransactionClient, ref: ContentRef, decision: Decision, mode: "create" | "upsert" = "upsert") {
    const status = decision.verdict;
    const data = { ...ref, status, source: decision.source, hitRules: decision.hitRules };
    // Newly allocated IDs have no prior target. Avoid a serializable upsert's
    // range locks on missing keys when posts and comments arrive together.
    const current = mode === "create" ? await tx.moderationTarget.create({ data }) : await tx.moderationTarget.upsert({
      where: { targetType_targetId: { targetType: ref.targetType, targetId: ref.targetId } },
      update: { status, source: decision.source, hitRules: decision.hitRules, latestAiId: null },
      create: data,
    });
    const aiResult = decision.ai ? await tx.aiReviewResult.create({
      data: { ...decision.ai, moderationId: current.id, targetId: ref.targetId, targetType: ref.targetType },
    }) : null;
    if (aiResult) await tx.moderationTarget.update({ where: { id: current.id }, data: { latestAiId: aiResult.id } });
    await tx.moderationRecord.create({
      data: { moderationId: current.id, result: status, source: decision.source, reason: decision.reason, aiReviewResultId: aiResult?.id },
    });
    if (status === "PENDING") {
      const community = await tx.community.findUniqueOrThrow({
        where: { id: ref.communityId },
        select: { ownerId: true, members: { where: { status: "APPROVED", role: "ADMIN" }, select: { userId: true } } },
      });
      const recipients = new Set([ref.authorId, community.ownerId, ...community.members.map(({ userId }) => userId)]);
      await tx.notification.createMany({
        data: [...recipients].map((userId) => ({
          userId, kind: "MODERATION_PENDING", message: userId === ref.authorId ? "你的内容正在等待审核" : "有内容等待人工审核",
          data: { targetType: ref.targetType, targetId: ref.targetId, communityId: ref.communityId },
        })),
      });
    }
  }

  async isFirstPublication(tx: Prisma.TransactionClient, ref: { targetType: "POST" | "COMMENT"; targetId: number }) {
    const published = await tx.moderationRecord.findFirst({
      where: { result: "PASS", target: { targetType: ref.targetType, targetId: ref.targetId } },
      select: { id: true },
    });
    return !published;
  }

  async notifyCommentPublished(tx: Prisma.TransactionClient, post: { id: number; authorId: number },
    comment: { id: number; authorId: number }, parent: { authorId: number } | null) {
    const userId = parent?.authorId ?? post.authorId;
    if (userId === comment.authorId) return;
    await tx.notification.create({
      data: { userId, kind: "NEW_COMMENT", message: parent ? "有人回复了你的评论" : "你的帖子有新评论",
        data: { postId: post.id, commentId: comment.id } },
    });
  }

  dispatchPublication(target: { targetType: "POST"; targetId: number; communityId: number }) {
    void this.dispatchApprovedPost(target).catch((error: unknown) =>
      this.logger.warn(error instanceof Error ? error.message : "已审核内容的发布回调调度失败"));
  }

  async ownerDeleted(tx: Prisma.TransactionClient, ref: ContentRef, user: AuthUser) {
    const target = await tx.moderationTarget.upsert({
      where: { targetType_targetId: { targetType: ref.targetType, targetId: ref.targetId } },
      create: { ...ref, status: "DELETE", source: "MANUAL", hitRules: [] },
      update: { status: "DELETE", source: "MANUAL" },
    });
    await tx.moderationRecord.create({
      data: { moderationId: target.id, result: "DELETE", source: "MANUAL", reason: "作者删除", reviewerId: user.sub, reviewedAt: new Date(), aiReviewResultId: target.latestAiId },
    });
  }

  async list(user: AuthUser, query: ModerationQueryDto) {
    const communityId = await this.permissions.managementScope(user, query.communityId);
    const { page, pageSize, skip } = pagination(query);
    const where: Prisma.ModerationTargetWhereInput = {
      communityId, targetId: query.targetId, sectionId: query.sectionId, authorId: query.authorId,
      targetType: query.targetType === "ALL" ? undefined : query.targetType,
      status: query.status === "ALL" ? undefined : query.status,
      createdAt: dateRange(query.from, query.to),
    };
    const author = query.author?.trim();
    if (author) {
      const authors = await this.prisma.user.findMany({
        where: { OR: [{ username: { contains: author } }, { displayName: { contains: author } }] },
        select: { id: true },
      });
      where.authorId = { in: authors.map(({ id }) => id).filter((id) => query.authorId === undefined || query.authorId === id) };
    }
    const keyword = query.keyword?.trim();
    if (keyword) {
      const [posts, comments, messages, files] = await Promise.all([
        this.prisma.post.findMany({ where: { OR: [{ title: { contains: keyword } }, { body: { contains: keyword } }] }, select: { id: true } }),
        this.prisma.comment.findMany({ where: { body: { contains: keyword } }, select: { id: true } }),
        this.prisma.channelMessage.findMany({ where: { body: { contains: keyword } }, select: { id: true } }),
        this.prisma.driveFile.findMany({ where: { name: { contains: keyword } }, select: { moderationId: true } }),
      ]);
      where.OR = [
        { targetType: "POST", targetId: { in: posts.map(({ id }) => id) } },
        { targetType: "COMMENT", targetId: { in: comments.map(({ id }) => id) } },
        { targetType: "CHANNEL_MESSAGE", targetId: { in: messages.map(({ id }) => id) } },
        { targetType: { in: ["FILE", "COMMENT_ATTACHMENT"] }, targetId: { in: files.map(({ moderationId }) => moderationId) } },
      ];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.moderationTarget.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip, take: pageSize, include: withAi }),
      this.prisma.moderationTarget.count({ where }),
    ]);
    const items = await Promise.all(rows.map((row) => this.item(user, row)));
    return { items, total, page, pageSize };
  }

  async detail(user: AuthUser, targetType: ModerationTargetType, targetId: number) {
    const target = await this.target(user, targetType, targetId);
    const [item, records] = await Promise.all([
      this.item(user, target),
      this.prisma.moderationRecord.findMany({ where: { moderationId: target.id }, orderBy: { id: "desc" } }),
    ]);
    const reviewers = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(records.flatMap(({ reviewerId }) => reviewerId == null ? [] : [reviewerId]))] } },
      select: { id: true, displayName: true },
    });
    const byId = new Map(reviewers.map((entry) => [entry.id, entry]));
    return { item, aiReview: target.latestAi, records: records.map((record) => ({
      ...record, targetType, targetId, actor: record.reviewerId == null ? null
        : byId.get(record.reviewerId) ?? { id: record.reviewerId, displayName: "用户 #" + record.reviewerId },
    })) };

  }

  async aiReviews(user: AuthUser, targetType: ModerationTargetType, targetId: number, latest: boolean) {
    const target = await this.target(user, targetType, targetId);
    if (latest) return target.latestAi;
    return this.prisma.aiReviewResult.findMany({ where: { moderationId: target.id }, orderBy: { id: "desc" } });
  }

  async review(user: AuthUser, id: number, dto: ReviewDto) {
    const reason = dto.reason.trim();
    if (!reason) throw new BadRequestException("请填写处置理由");
    const target = await this.target(user, dto.targetType, id);
    if (dto.revision !== undefined && dto.revision !== target.updatedAt.toISOString()) throw new ConflictException("审核记录已更新，请刷新后再试");
    if (target.status === "DELETE") throw new ConflictException("已删除内容不可恢复或再次处置");
    const fileTarget = target.targetType === "FILE" || target.targetType === "COMMENT_ATTACHMENT";
    const shared = fileTarget && await this.prisma.driveFile.findFirst({ where: { moderationId: id, shared: true }, select: { id: true } });
    if (shared) return this.reviewSharedFile(user, shared.id, target, dto.verdict, reason);
    const { publication, visibleComment } = await this.prisma.$transaction(async (tx) => {
      const status = statusByVerdict[dto.verdict];
      const targetWhere = { id, status: { not: "DELETED" as const } };
      let visibleComment: CommentPublication | null = null;
      let changed;
      if (target.targetType === "POST") changed = await tx.post.updateMany({ where: targetWhere, data: { status } });
      else if (target.targetType === "COMMENT") {
        const comment = await tx.comment.findUnique({ where: { id }, select: { postId: true } });
        if (!comment) throw new ConflictException("评论已不存在，请刷新后再试");
        // Comment creates, edits and removal share this lock with review.
        // Check current ancestors after locking, not the pre-lock snapshot.
        await lockPost(tx, comment.postId);
        if (dto.verdict === "PASS") {
          visibleComment = await tx.comment.findFirst({
            where: { ...targetWhere, post: { status: "PUBLISHED" }, OR: [{ parentId: null }, { parent: { status: "PUBLISHED" } }] },
            select: commentPublicationSelect,
          });
          if (!visibleComment) throw new ConflictException("请先公开所属帖子及上级评论，再通过此评论");
        }
        changed = await tx.comment.updateMany({ where: targetWhere, data: { status } });
      } else if (target.targetType === "CHANNEL_MESSAGE") changed = await tx.channelMessage.updateMany({ where: targetWhere, data: { status } });
      else if (target.targetType === "FILE" || target.targetType === "COMMENT_ATTACHMENT") {
        changed = await tx.driveFile.updateMany({ where: { moderationId: id, status: "READY", reviewStatus: { not: "DELETED" } }, data: { reviewStatus: status } });
      }
      else throw new BadRequestException("当前内容类型不支持人工处置");
      if (!changed.count) throw new ConflictException("内容状态已变化，请刷新后再试");
      const updated = await tx.moderationTarget.updateMany({
        where: { id: target.id, updatedAt: target.updatedAt }, data: { status: dto.verdict, source: "MANUAL" },
      });
      if (!updated.count) throw new ConflictException("已有其他处理记录，请刷新后再试");
      const publication = dto.verdict === "PASS" && target.status !== "PASS"
        && (target.targetType === "POST" || target.targetType === "COMMENT")
        && await this.isFirstPublication(tx, { targetType: target.targetType, targetId: id })
        ? { targetType: target.targetType, targetId: id, communityId: target.communityId } : null;
      if (publication?.targetType === "COMMENT" && visibleComment) {
        await this.notifyCommentPublished(tx, visibleComment.post, visibleComment, visibleComment.parent);
      }
      await tx.moderationRecord.create({
        data: { moderationId: target.id, result: dto.verdict, source: "MANUAL", reason, reviewerId: user.sub,
          reviewedAt: new Date(), aiReviewResultId: target.latestAiId },
      });
      await tx.notification.create({
        data: { userId: target.authorId, kind: "MODERATION_REVIEW", message: "你的内容已有审核结果",
          data: { targetType: dto.targetType, targetId: id, status: dto.verdict, reason } },
      });
      return { publication, visibleComment };
    }, target.targetType === "COMMENT" ? { isolationLevel: "ReadCommitted" } : undefined);
    if (target.targetType === "CHANNEL_MESSAGE") this.events.emit("channel.review", id);
    if (target.targetType === "FILE" || target.targetType === "COMMENT_ATTACHMENT") this.files.notifyAttachmentChange(id);
    if (publication?.targetType === "POST") this.dispatchPublication({ ...publication, targetType: "POST" });
    if (publication?.targetType === "COMMENT" && visibleComment) {
      const { post, parent: _, author, ...comment } = visibleComment;
      void this.hooks.dispatch(target.communityId, "AFTER_COMMENT", { actor: { sub: comment.authorId, role: author.role }, post, comment });
    }
    return { success: true };
  }

  async recordDriveIntake(tx: Prisma.TransactionClient, ref: ContentRef, decision: Decision, capacityRejected: boolean, rejected: DriveFile[]) {
    await this.record(tx, ref, capacityRejected
      ? { ...decision, verdict: "HIDE", source: "RULE", reason: DRIVE_CAPACITY_REASON } : decision);
    if (capacityRejected) await this.notifyDriveCapacity(tx, ref);
    await this.recordDriveCapacityRejections(tx, rejected);
  }

  private async notifyDriveCapacity(tx: Prisma.TransactionClient,
    ref: Pick<ContentRef, "targetType" | "targetId" | "authorId" | "communityId">) {
    await tx.notification.create({ data: { userId: ref.authorId, kind: "MODERATION_REVIEW", message: DRIVE_CAPACITY_REASON,
      data: { targetType: ref.targetType, targetId: ref.targetId, communityId: ref.communityId, status: "HIDE", reason: DRIVE_CAPACITY_REASON } } });
  }

  private async recordDriveCapacityRejections(tx: Prisma.TransactionClient, files: DriveFile[]) {
    for (const file of files) {
      const targetType = file.reviewType === "COMMENT_ATTACHMENT" ? "COMMENT_ATTACHMENT" : "FILE";
      const ref = { targetType, targetId: file.moderationId, authorId: file.uploaderId, communityId: file.communityId, sectionId: null } as const;
      const target = await tx.moderationTarget.findUnique({ where: { targetType_targetId: { targetType, targetId: ref.targetId } } });
      if (target) {
        await tx.moderationTarget.update({ where: { id: target.id }, data: { status: "HIDE", source: "RULE" } });
        await tx.moderationRecord.create({ data: { moderationId: target.id, source: "RULE", result: "HIDE",
          reason: DRIVE_CAPACITY_REASON, aiReviewResultId: target.latestAiId } });
      } else {
        await this.record(tx, ref, { source: "RULE", verdict: "HIDE", reason: DRIVE_CAPACITY_REASON, hitRules: [] });
      }
      await this.notifyDriveCapacity(tx, ref);
    }
  }

  private async reviewSharedFile(user: AuthUser, fileId: string, target: Target, verdict: ReviewDto["verdict"], reason: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockDrive(tx, target.communityId);
      await this.permissions.assertCanManageCommunity(user, target.communityId, tx);
      const current = await tx.moderationTarget.findUnique({ where: { id: target.id } });
      if (!current || +current.updatedAt !== +target.updatedAt || current.status === "DELETE") {
        throw new ConflictException("审核记录已更新，请刷新后再试");
      }
      const file = await tx.driveFile.findFirst({ where: { id: fileId, status: "READY", reviewStatus: { not: "DELETED" } } });
      if (!file) throw new ConflictException("文件状态已变化，请刷新后再试");
      if (verdict === "PASS" && file.reviewStatus === "PUBLISHED") return null;
      const transition = await this.files.prepareReview(tx, file, statusByVerdict[verdict]);
      if (transition.capacityRejected && file.error === DRIVE_CAPACITY_REASON && file.reviewStatus === "HIDDEN") return null;
      const status = transition.capacityRejected ? "HIDE" : verdict;
      const source = transition.capacityRejected ? "RULE" : "MANUAL";
      const effectiveReason = transition.capacityRejected ? DRIVE_CAPACITY_REASON : reason;
      const updated = await tx.driveFile.update({ where: { id: file.id }, data: { reviewStatus: transition.status,
        status: status === "DELETE" ? "DELETED" : undefined, name: transition.name, error: status === "HIDE" ? effectiveReason : transition.error,
        firstPublishedAt: transition.firstPublication ? new Date() : undefined, draftExpiresAt: status === "DELETE" ? new Date() : undefined } });
      const rejected = status === "PASS" ? await this.files.rejectOverCapacity(tx, file.communityId) : [];
      await tx.moderationTarget.update({ where: { id: current.id }, data: { status, source } });
      await tx.moderationRecord.create({ data: { moderationId: current.id, result: status, source, reason: effectiveReason,
        reviewerId: user.sub, reviewedAt: new Date(), aiReviewResultId: current.latestAiId } });
      await tx.notification.create({ data: { userId: current.authorId, kind: "MODERATION_REVIEW", message: "你的内容已有审核结果",
        data: { targetType: current.targetType, targetId: current.targetId, status, reason: effectiveReason } } });
      await this.recordDriveCapacityRejections(tx, rejected);
      return { updated, rejected, firstPublication: transition.firstPublication };
    }, DRIVE_TRANSACTION);
    if (result) {
      const { updated, rejected, firstPublication } = result;
      this.files.publishFileChanges(updated, firstPublication, rejected);
      if (updated.status === "DELETED") await this.files.clearRemovedStorage(updated);
    }
    return { success: true };
  }

  private async dispatchApprovedPost({ targetId, communityId }: { targetId: number; communityId: number }) {
    const post = await this.prisma.post.findFirst({ where: { id: targetId, status: "PUBLISHED" },
      select: { id: true, authorId: true, postType: true, author: { select: { role: true } } } });
    if (post) void this.hooks.dispatch(communityId, "AFTER_POST_PUBLISH", {
      actor: { sub: post.authorId, role: post.author.role }, post,
    });
  }

  async blocked(user: AuthUser, communityId: number, query: { page?: number; pageSize?: number }) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const { page, pageSize, skip } = pagination(query);
    const where = { communityId, action: "CONTENT_BLOCKED_BY_RULE" };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, skip, take: pageSize, orderBy: { id: "desc" } }),
      this.prisma.auditLog.count({ where }),
    ]);
    const authors = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map(({ actorId }) => actorId))] } },
      select: { id: true, displayName: true },
    });
    const byId = new Map(authors.map((author) => [author.id, author]));
    return { items: rows.map((row) => {
      const rules = row.details && typeof row.details === "object" && "hitRules" in row.details && Array.isArray(row.details.hitRules)
        ? row.details.hitRules.filter((rule): rule is string => typeof rule === "string") : [];
      const verdict = row.details && typeof row.details === "object" && "action" in row.details && row.details.action === "REVISE"
        ? "REVISE" : "BLOCK";
      return { id: row.id, source: "RULE", verdict, createdAt: row.createdAt,
        actor: byId.get(row.actorId) ?? { id: row.actorId, displayName: "用户 #" + row.actorId },
        reason: rules.length ? rules.join("、") : "命中文本拦截规则", modelReviewId: null, matches: [] };
    }), total, page, pageSize };
  }

  private findPolicy(communityId: number, scope: ModerationPolicyScope) {
    const where = { communityId };
    return scope === "CLOUD"
      ? this.prisma.cloudModerationPolicy.findUnique({ where })
      : this.prisma.moderationPolicy.findUnique({ where });
  }

  private activeWords(communityId: number) {
    return this.prisma.sensitiveWord.findMany({ where: { communityId: { in: [0, communityId] }, active: true } });
  }

  async getPolicy(user: AuthUser, communityId: number, scope: ModerationPolicyScope = "CONTENT") {
    await this.assertCommunity(user, communityId);
    const policy = await this.findPolicy(communityId, scope) ?? { communityId, ...defaults };
    return { ...policy, modelRules: readModelRules(policy.modelRules) };
  }

  async putPolicy(user: AuthUser, communityId: number, dto: ModerationPolicyDto, scope: ModerationPolicyScope = "CONTENT") {
    await this.assertCommunity(user, communityId);
    const mode = dto.mode ?? (typeof dto.aiEnabled === "boolean" ? dto.aiEnabled ? "MODEL" : "PASS" : undefined);
    const modelRules = dto.modelRules?.map(({ text, enabled }) => ({ text: text.trim(), enabled }));
    if (modelRules?.some(rule => !rule.text)) throw new BadRequestException("审核规则不能为空");
    const data = { mode, aiEnabled: mode === undefined ? undefined : mode === "MODEL", modelRules,
      lowRisk: dto.lowRisk ?? undefined, mediumRisk: dto.mediumRisk ?? undefined, onFailure: dto.onFailure ?? undefined };
    return this.prisma.$transaction(async (tx) => {
      const args = { where: { communityId }, create: { communityId, ...data }, update: data };
      const result = scope === "CLOUD" ? await tx.cloudModerationPolicy.upsert(args) : await tx.moderationPolicy.upsert(args);
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, action: "UPDATE_MODERATION_POLICY", details: { ...data, scope } } });
      return { ...result, modelRules: readModelRules(result.modelRules) };
    });
  }

  async preview(user: AuthUser, communityId: number, scope: ModerationPolicyScope, input: ModerationPreviewInput): Promise<ModerationPreviewResult> {
    await this.assertCommunity(user, communityId);
    if (!input.text.trim()) throw new BadRequestException("请输入要试跑的内容");
    const [policy, words] = await Promise.all([this.findPolicy(communityId, scope), this.activeWords(communityId)]);
    const { hits, action } = wordMatches(input.text, words);
    if (action) return { action, source: "WORD", wordHits: hits.length };
    const config = policy ?? defaults;
    const mode = modeOf(config);
    if (mode === "MANUAL") return { action: "REVIEW", source: "MANUAL" };
    let result: ModerationPreviewResult = { action: "PASS", source: "PASS" };
    if (mode === "MODEL") result = input.modelResult === "FAILURE"
      ? { action: config.onFailure === "BLOCK" ? "REJECT" : config.onFailure === "PENDING" ? "REVIEW" : "PASS", source: "FAILURE" }
      : { action: riskAction(config, input.modelResult ?? "LOW"), source: "MODEL" };
    return result.action === "PASS" && scope === "CONTENT" && input.sectionReview ? { action: "REVIEW", source: "SECTION" } : result;
  }

  async words(user: AuthUser, communityId: number) {
    await this.assertCommunity(user, communityId);
    return this.prisma.sensitiveWord.findMany({ where: { communityId }, orderBy: { id: "asc" } });
  }

  async saveWord(user: AuthUser, communityId: number, dto: SensitiveWordDto, id?: number) {
    await this.assertCommunity(user, communityId);
    const word = dto.word?.trim();
    if ((!id || dto.word !== undefined) && (!word || !normalize(word))) throw new BadRequestException("敏感词不能为空");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const data = { word, active: dto.active, action: dto.action };
        const result = id === undefined
          ? await tx.sensitiveWord.create({ data: { ...data, communityId, word: word! } })
          : await tx.sensitiveWord.update({ where: { id, communityId }, data });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: result.id, action: "SAVE_SENSITIVE_WORD" } });
        return result;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") throw new ConflictException("该词条已存在");
        if (error.code === "P2025") throw new NotFoundException("词条不存在");
      }
      throw error;
    }
  }

  async deleteWord(user: AuthUser, communityId: number, id: number) {
    await this.assertCommunity(user, communityId);
    return this.prisma.$transaction(async (tx) => {
      const result = await tx.sensitiveWord.deleteMany({ where: { communityId, id } });
      if (!result.count) throw new NotFoundException("词条不存在");
      await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: id, action: "DELETE_SENSITIVE_WORD" } });
      return null;
    });
  }

  private async assertCommunity(user: AuthUser, id: number) {
    if (id === 0) return this.permissions.assertPlatformAdmin(user);
    await this.permissions.assertCanManageCommunity(user, id);
    if (!(await this.prisma.community.count({ where: { id } }))) throw new NotFoundException("社区不存在");
  }

  private async target(user: AuthUser, targetType: ModerationTargetType, targetId: number) {
    const target = await this.prisma.moderationTarget.findUnique({
      where: { targetType_targetId: { targetType, targetId } }, include: withAi,
    });
    if (!target) throw new NotFoundException("审核对象不存在");
    if (!(await this.permissions.canManageCommunity(user, target.communityId))) {
      await this.prisma.auditLog.create({ data: { actorId: user.sub, communityId: target.communityId, action: "DENIED_MODERATION_ACCESS", targetId, details: { targetType } } });
      await this.permissions.assertCanManageCommunity(user, target.communityId);
    }
    return target;
  }

  private async item(user: AuthUser, target: Target) {
    const { targetType, targetId, latestAi, ...row } = target;
    if (targetType === "FILE" || targetType === "COMMENT_ATTACHMENT") {
      const file = await this.prisma.driveFile.findUnique({
        where: { moderationId: targetId },
        include: { uploader: contentSelect.author, community: { select: { id: true, name: true } } },
      });
      if (!file) throw new NotFoundException("审核对象已不存在");
      return {
        id: row.id, targetType, targetId, status: row.status, source: row.source, createdAt: row.createdAt, revision: row.updatedAt.toISOString(),
        hitRules: row.hitRules, riskLevel: latestAi?.riskLevel, aiLabels: latestAi?.labels,
        aiRecommendation: latestAi?.recommendation, aiStatus: latestAi?.status,
        snapshot: {
          authorId: file.uploader.id, authorName: file.uploader.displayName, authorUsername: file.uploader.username, authorAvatarUrl: file.uploader.avatarUrl,
          communityId: file.community.id, communityName: file.community.name,
          title: file.name, sectionId: null, sectionName: null, body: file.mimeType,
          excerpt: file.name, publishedAt: file.createdAt, attachments: [this.files.preview(file, user)],
          visibleState: file.reviewStatus === "PUBLISHED" ? "VISIBLE" : file.reviewStatus === "DELETED" ? "DELETED" : "HIDDEN",
        },
      };
    }
    if (targetType === "CHANNEL_MESSAGE") {
      const message = await this.prisma.channelMessage.findUnique({
        where: { id: targetId }, select: { body: true, status: true, createdAt: true, author: contentSelect.author, attachments: contentSelect.attachments,
          channel: { select: { name: true, community: { select: { id: true, name: true } } } } },
      });
      if (!message) throw new NotFoundException("审核对象已不存在");
      return {
        id: row.id, targetType, targetId, status: row.status, source: row.source, createdAt: row.createdAt, revision: row.updatedAt.toISOString(),
        hitRules: row.hitRules, riskLevel: latestAi?.riskLevel, aiLabels: latestAi?.labels, aiRecommendation: latestAi?.recommendation, aiStatus: latestAi?.status,
        snapshot: {
          authorId: message.author.id, authorName: message.author.displayName, authorUsername: message.author.username, authorAvatarUrl: message.author.avatarUrl,
          communityId: message.channel.community.id, communityName: message.channel.community.name,
          title: message.channel.name, sectionId: null, sectionName: null, body: message.body,
          excerpt: message.body.slice(0, 160), publishedAt: message.createdAt,
          attachments: message.attachments.map(({ file }) => this.files.preview(file, user)),
          visibleState: message.status === "PUBLISHED" ? "VISIBLE" : message.status === "DELETED" ? "DELETED" : "HIDDEN",
        },
      };
    }
    const content = targetType === "POST"
      ? await this.prisma.post.findUnique({ where: { id: targetId }, select: { ...contentSelect, ...contextSelect, title: true } })
      : targetType === "COMMENT"
        ? await this.prisma.comment.findUnique({ where: { id: targetId }, select: { ...contentSelect, post: { select: contextSelect } } })
        : null;
    if (!content) throw new NotFoundException("审核对象已不存在");
    const context = "post" in content ? content.post : content;
    const body = content.body ?? "";
    return {
      id: row.id, targetType, targetId, status: row.status, source: row.source, createdAt: row.createdAt, revision: row.updatedAt.toISOString(),
      hitRules: row.hitRules, riskLevel: latestAi?.riskLevel, aiLabels: latestAi?.labels,
      aiRecommendation: latestAi?.recommendation, aiStatus: latestAi?.status,
      snapshot: {
        authorId: content.author.id, authorName: content.author.displayName, authorUsername: content.author.username, authorAvatarUrl: content.author.avatarUrl,
        communityId: context.community.id, communityName: context.community.name, sectionId: context.section.id,
        sectionName: context.section.name, title: "title" in content ? content.title : null,
        body, excerpt: body.slice(0, 160), publishedAt: content.createdAt,
        visibleState: content.status === "PUBLISHED" ? "VISIBLE" : content.status === "DELETED" ? "DELETED" : "HIDDEN",
        attachments: content.attachments.map(({ file }) => this.files.preview(file, user)),
      },
    };
  }
}
