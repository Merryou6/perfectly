import { HookService } from "../hooks/hook.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { randomInt } from "node:crypto";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { InteractionService, lockPost } from "./interaction.service";
import type { ParticipationDto, ResolveSpecialDto } from "./interaction.dto";

type Option = { id: number; label: string };
type Config = ({ allowChange?: boolean; resultsVisibility?: "AFTER_CLOSE" | "AFTER_PARTICIPATION" }) & (
  | { type: "POLL"; options: Option[]; maxChoices: number; resultsAfterClose: boolean }
  | { type: "RATING"; options: Option[]; min: number; max: number }
  | { type: "LOTTERY"; memberOnly: boolean; winnerCount: number; minParticipants?: number }
  | { type: "PREDICTION"; options: Option[] }
  | { type: "QNA" });

function lifecycle(state: { startsAt: Date | null; endsAt: Date | null; closedAt: Date | null; cancelled: boolean }) {
  const now = new Date();
  if (state.cancelled) return "CANCELLED";
  if (state.closedAt || (state.endsAt && state.endsAt <= now)) return "CLOSED";
  if (state.startsAt && state.startsAt > now) return "SCHEDULED";
  return "OPEN";
}

@Injectable()
export class SpecialService {
  constructor(
    private readonly prisma: PrismaService, private readonly comments: InteractionService,
    private readonly permissions: PermissionService, private readonly hooks: HookService,
  ) {}

  async details(id: number, user?: AuthUser) {
    const { post, state } = await this.load(this.prisma, id);
    const config = state.config as Config;
    const status = lifecycle(state);
    const own = user ? await this.prisma.specialParticipation.findUnique({
      where: { postId_userId: { postId: id, userId: user.sub } }, select: { value: true },
    }) : null;
    const scoreComments = config.type === "RATING" && user && own ? await this.prisma.comment.findMany({
      where: { postId: id, authorId: user.sub, scoreTargetId: { not: null }, status: { in: ["PUBLISHED", "PENDING"] } },
      orderBy: { id: "asc" }, select: { scoreTargetId: true, scoreValue: true },
    }) : [];
    const commentedScores = new Map(scoreComments.flatMap(({ scoreTargetId, scoreValue }) =>
      scoreTargetId !== null && scoreValue !== null ? [[scoreTargetId, scoreValue] as const] : []));
    const visibility = config.resultsVisibility ?? (config.type === "POLL" && config.resultsAfterClose ? "AFTER_CLOSE" : undefined);
    const statsAllowed = visibility === "AFTER_CLOSE" ? status === "CLOSED"
      : visibility === "AFTER_PARTICIPATION" ? Boolean(own) || status === "CLOSED" : true;
    const manages = user ? user.sub === post.authorId || (config.type !== "QNA" && await this.permissions.canManageCommunity(user, post.communityId)) : false;
    const membership = user && config.type === "LOTTERY" && config.memberOnly && user.role !== "ADMIN" && user.sub !== post.community.ownerId
      ? await this.prisma.communityMember.findUnique({ where: { communityId_userId: { communityId: post.communityId, userId: user.sub } }, select: {status:true} })
      : null;
    const membershipRequired = Boolean(user && config.type === "LOTTERY" && config.memberOnly && user.role !== "ADMIN"
      && user.sub !== post.community.ownerId && membership?.status !== "APPROVED");
    const entries = statsAllowed ? await this.prisma.specialParticipation.findMany({ where: { postId: id }, select: { value: true } }) : [];
    let statistics: unknown = statsAllowed ? { participants: entries.length } : null;
    if (statsAllowed && (config.type === "POLL" || config.type === "PREDICTION")) {
      statistics = { participants: entries.length, options: config.options.map((option) => ({
        ...option, count: entries.filter(({ value }) => Array.isArray(value) && value.includes(option.id)).length,
      })) };
    } else if (config.type === "RATING") {
      statistics = { participants: entries.length, options: config.options.map((option) => {
        const scores = entries.flatMap(({ value }) => {
          const score = (value as Record<string, number>)[String(option.id)];
          return typeof score === "number" ? [score] : [];
        });
        return { ...option, count: scores.length, average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null };
      }) };
    }
    let result = state.result;
    if (config.type === "QNA" && result && !Array.isArray(result) && typeof result === "object" && typeof result.commentId === "number") {
      const exists = await this.prisma.comment.count({ where: { id: result.commentId, postId: id, status: "PUBLISHED", parentId: null } });
      if (!exists) result = null;
    }
    const winners = config.type === "LOTTERY" && result && !Array.isArray(result) && typeof result === "object"
      && Array.isArray(result.winners) ? result.winners.filter((item): item is number => typeof item === "number") : [];
    const winnerProfiles = winners.length ? await this.prisma.user.findMany({
      where: { id: { in: winners }, status: "ACTIVE" }, select: { id: true, displayName: true },
    }) : [];
    return { ...state, status, result, statistics, serverTime: new Date(), resultsVisibility: visibility ?? "ALWAYS",
      commentsEnabled: post.commentsEnabled, membershipRequired, winnerProfiles, myEntry: own?.value ?? null,
      ...(config.type === "RATING" && user ? { commentedScores: [...commentedScores].map(([targetId, score]) => ({ targetId, score })) } : {}),
      canParticipate: Boolean(user && status === "OPEN" && config.type !== "QNA" && !membershipRequired
        && post.community.status === "NORMAL" && post.section.status === "NORMAL" && !(own && (config.type === "LOTTERY" || (config.allowChange === false && config.type !== "RATING")))),
      canResolve: Boolean(manages && !state.cancelled && (config.type === "QNA" ? post.commentsEnabled : !state.closedAt
        && (config.type === "LOTTERY" || config.type === "PREDICTION" ? status === "CLOSED" : status !== "SCHEDULED"))),
      canCancel: Boolean(manages && config.type !== "QNA" && !state.cancelled && !state.closedAt),
    };
  }

  async participate(user: AuthUser, id: number, dto: ParticipationDto) {
    const { post, state } = await this.load(this.prisma, id);
    const config = state.config as Config;
    this.assertOpen(state);
    if (config.type === "QNA") throw new BadRequestException("请通过评论接口回答问题");
    const { value, summary } = this.participation(config, dto.value);
    const commentText = dto.comment?.trim();
    if ((dto.includeComment || commentText) && !["POLL", "RATING"].includes(config.type)) throw new BadRequestException("此活动类型不支持随参与提交评论");
    const prepared = (dto.includeComment || commentText) ? await this.comments.prepare(user, post, { body: commentText ? `${commentText}\n${summary}` : summary }, commentText ?? "") : null;
    const entry = await this.prisma.$transaction(async (tx) => {
      await lockPost(tx, id);
      const current = await this.load(tx, id);
      this.assertOpen(current.state);
      if (JSON.stringify(current.state.config) !== JSON.stringify(state.config)) throw new ConflictException("活动规则已变更，请刷新后重试");
      if (current.post.community.status !== "NORMAL" || current.post.section.status !== "NORMAL") throw new ForbiddenException("社区或分区当前不可参与");
      if (config.type === "LOTTERY" && config.memberOnly) {
        const member = await tx.communityMember.findUnique({ where: { communityId_userId: { communityId: post.communityId, userId: user.sub } } });
        if (member?.status !== "APPROVED" && current.post.community.ownerId !== user.sub && user.role !== "ADMIN") {
          throw new ForbiddenException("抽奖仅对社区成员开放");
        }
      }
      const where = { postId_userId: { postId: id, userId: user.sub } };
      const previous = await tx.specialParticipation.findUnique({ where });
      if (previous && config.type === "LOTTERY") return { participation: previous, comment: null, first: false };
      if (previous && config.allowChange === false) {
        if (config.type !== "RATING") throw new ConflictException("此活动不允许修改已提交的选择");
        if (Object.keys(value as object).some((item) => Object.hasOwn(previous.value as object, item))) {
          throw new ConflictException("此活动不允许修改已提交的对象分数");
        }
      }
      const merged = config.type === "RATING" && previous ? { ...previous.value as object, ...value as object } : value;
      const participation = await tx.specialParticipation.upsert({
        where, create: { postId: id, userId: user.sub, value: merged }, update: { value: merged },
      });
      const comment = prepared ? await this.comments.insert(tx, user, current.post, prepared) : null;
      return { participation, comment, first: !previous };
    });
    if (entry.first) {
      const event = ({ POLL: "AFTER_VOTE", RATING: "AFTER_RATE", PREDICTION: "AFTER_PREDICTION_JOIN", LOTTERY: "AFTER_LOTTERY_JOIN" } as const)[config.type];
      await this.hooks.dispatch(post.communityId, event, { actor: user, post });
    }
    if (entry.comment) await this.comments.commentPublished(user, post, entry.comment, commentText ?? "");
    return { participation: entry.participation, comment: entry.comment, activity: await this.details(id, user) };
  }

  async resolve(user: AuthUser, id: number, dto: ResolveSpecialDto, cancel = false) {
    const accepted = await this.prisma.$transaction(async (tx) => {
      await lockPost(tx, id);
      const { post, state } = await this.load(tx, id);
      if (post.authorId !== user.sub) {
        if (post.postType === "QNA" || !(await this.permissions.canManageCommunity(user, post.communityId))) {
          throw new ForbiddenException("只有发布者能执行此操作");
        }
      }
      if (state.cancelled) throw new ConflictException("活动已取消");
      const config = state.config as Config;
      if (cancel) {
        if (state.closedAt || config.type === "QNA") throw new ConflictException("当前活动不能取消");
        await tx.specialPost.update({ where: { postId: id }, data: { cancelled: true, closedAt: new Date() } });
        return;
      }
      if (config.type === "QNA") {
        if (!post.commentsEnabled) throw new ConflictException("帖子评论已关闭");
        const previous = state.result as { commentId?: number } | null;
        if (config.allowChange === false && previous?.commentId && previous.commentId !== dto.commentId
          && await tx.comment.count({ where: { id: previous.commentId, postId: id, status: "PUBLISHED", parentId: null } })) {
          throw new ConflictException("此问答不允许更换已采纳的回答");
        }
        const answer = await tx.comment.findFirst({ where: { id: dto.commentId ?? 0, postId: id, parentId: null, status: "PUBLISHED", authorId: { not: post.authorId } } });
        if (!answer) throw new BadRequestException("请选择本帖下可见的回答");
        if (previous?.commentId === answer.id) return;
        await tx.specialPost.update({ where: { postId: id }, data: { result: { commentId: answer.id } } });
        return { post, answer };
      }
      if (state.closedAt) throw new ConflictException("结果已公布");
      if ((config.type === "LOTTERY" || config.type === "PREDICTION") && lifecycle(state) !== "CLOSED") {
        throw new ConflictException("活动截止后才能公布结果");
      }
      let result: Prisma.InputJsonValue | undefined;
      if (config.type === "PREDICTION") {
        if (!config.options.some(({ id }) => id === dto.optionId)) throw new BadRequestException("请选择有效的正确选项");
        result = { optionId: dto.optionId! };
      }
      if (config.type === "LOTTERY") {
        const entries = await tx.specialParticipation.findMany({ where: { postId: id }, orderBy: { userId: "asc" }, select: { userId: true } });
        const pool = entries.map(({ userId }) => userId);
        const insufficient = config.minParticipants !== undefined && pool.length < config.minParticipants;
        const winnerCount = insufficient ? 0 : Math.min(config.winnerCount, pool.length);
        for (let index = 0; index < winnerCount; index++) {
          const selected = randomInt(index, pool.length);
          [pool[index], pool[selected]] = [pool[selected], pool[index]];
        }
        const winners = pool.slice(0, winnerCount);
        result = { winners, participantCount: entries.length, ...(insufficient ? { insufficient: true } : {}), drawnBy: user.sub, algorithm: "fisher-yates-crypto" };
        if (entries.length) await tx.notification.createMany({
          data: entries.map(({ userId }) => ({
            userId, kind: "LOTTERY_RESULT", message: insufficient ? "未达到最低参与人数，本次抽奖未产生中奖者" : winners.includes(userId) ? "你已中奖" : "抽奖已开奖，你未中奖",
            data: { postId: id, won: winners.includes(userId) },
          })),
        });
      }
      await tx.specialPost.update({ where: { postId: id }, data: { closedAt: new Date(), result } });
    });
    if (accepted) await this.hooks.dispatch(accepted.post.communityId, "AFTER_ANSWER_ACCEPTED", {
      actor: { sub: accepted.answer.authorId }, post: accepted.post, comment: accepted.answer,
    });
    return this.details(id, user);
  }

  private async load(tx: Prisma.TransactionClient, id: number) {
    const post = await tx.post.findFirst({ where: { id, status: "PUBLISHED" }, include: { special: true, community: true, section: true } });
    if (!post?.special) throw new NotFoundException("活动帖子不存在或不可见");
    return { post, state: post.special };
  }

  private assertOpen(state: Parameters<typeof lifecycle>[0]) {
    if (lifecycle(state) !== "OPEN") throw new ConflictException("活动尚未开始或已结束");
  }

  private participation(config: Exclude<Config, { type: "QNA" }>, input: unknown): { value: Prisma.InputJsonValue; summary: string } {
    if (config.type === "LOTTERY") return { value: { joined: true }, summary: "" };
    if (config.type === "RATING") {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("请提交评分对象与分数");
      const entries = Object.entries(input);
      if (!entries.length || entries.some(([id, score]) => !config.options.some((option) => String(option.id) === id)
        || typeof score !== "number" || !Number.isInteger(score) || score < 2 || score > 10 || score % 2 !== 0)) {
        throw new BadRequestException("评分对象或分数不合法");
      }
      return { value: Object.fromEntries(entries), summary: entries.map(([id, score]) => `${config.options.find((option) => String(option.id) === id)?.label} ${score} 分`).join("、") };
    }
    const options = Array.isArray(input) ? [...new Set(input)] : [input];
    const max = config.type === "POLL" ? config.maxChoices : 1;
    if (!options.length || options.length > max || options.some((id) => !config.options.some((option) => option.id === id))) {
      throw new BadRequestException("选择数量或选项不合法");
    }
    return { value: options as number[], summary: `已选择 ${config.options.filter(({ id }) => options.includes(id)).map(({ label }) => label).join("、")}` };
  }
}
