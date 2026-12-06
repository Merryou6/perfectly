import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { EventEmitter } from "node:events";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { PaginationQueryDto } from "../../common/dto/pagination-query.dto";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { ModerationService } from "../moderation/moderation.service";

const author = { select: { id: true, username: true, displayName: true, avatarUrl: true } };
type ChannelInput = { name?: string; description?: string; kind?: string; memberOnly?: boolean; active?: boolean };
type ChannelKey = Pick<Prisma.ChannelGetPayload<{}>, "id" | "communityId">;

@Injectable()
export class ChannelService {
  readonly events = new EventEmitter();

  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly moderation: ModerationService, private readonly jwt: JwtService, private readonly config: ConfigService,
  ) {}

  async list(user: AuthUser, communityId: number, manage: boolean) {
    if (manage) await this.permissions.assertCanManageCommunity(user, communityId);
    const community = await this.prisma.community.findUnique({ where: { id: communityId }, select: { ownerId: true } });
    if (!community) throw new NotFoundException("社区不存在");
    const member = await this.membership(user, communityId);
    return this.prisma.channel.findMany({
      where: { communityId, active: manage ? undefined : true,
        memberOnly: manage || user.role === "ADMIN" || community.ownerId === user.sub || member?.status === "APPROVED" ? undefined : false },
      orderBy: { id: "asc" },
    });
  }

  async save(user: AuthUser, communityId: number, dto: ChannelInput, id?: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const name = dto.name?.trim();
    if ((!id || dto.name !== undefined) && !name) throw new BadRequestException("频道名称不能为空");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const data = { name, description: dto.description?.trim(), kind: dto.kind, memberOnly: dto.memberOnly, active: dto.active };
        const channel = id === undefined
          ? await tx.channel.create({ data: { ...data, name: name!, communityId } })
          : await tx.channel.update({ where: { id, communityId }, data });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: channel.id, action: "SAVE_CHANNEL" } });
        return channel;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") throw new ConflictException("该频道名称已存在");
        if (error.code === "P2025" || error.code === "P2003") throw new NotFoundException("频道或社区不存在");
      }
      throw error;
    }
  }

  async access(user: AuthUser, { communityId, id }: ChannelKey) {
    const channel = await this.prisma.channel.findFirst({
      where: { id, communityId, active: true }, include: { community: { select: { status: true, ownerId: true } } },
    });
    if (!channel) throw new NotFoundException("频道不存在或已关闭");
    const member = await this.membership(user, communityId);
    if (channel.memberOnly && user.role !== "ADMIN" && channel.community.ownerId !== user.sub && member?.status !== "APPROVED") {
      throw new ForbiddenException("只有社区成员可进入该频道");
    }
    return { ...channel, muted: member?.muted ?? false };
  }

  async roomTicket(user: AuthUser, key: ChannelKey) {
    const channel = await this.access(user, key);
    return {
      token: this.jwt.sign({ ...user, channelId: key.id, communityId: key.communityId }, { audience: "channel", expiresIn: "45s" }),
      path: `/ws/communities/${key.communityId}/channels/${key.id}`,
      expiresIn: 45, kind: channel.kind,
      iceServers: this.config.get<string>("WEBRTC_ICE_URLS", "").split(",").map((url) => url.trim())
        .filter((url) => /^(?:stun|stuns|turn|turns):/.test(url)).map((urls) => ({
          urls, ...(/^turns?:/.test(urls) ? {
            username: this.config.get<string>("WEBRTC_TURN_USERNAME"),
            credential: this.config.get<string>("WEBRTC_TURN_CREDENTIAL"),
          } : {}),
        })),
    };
  }

  async authenticate(token: string, key: ChannelKey) {
    const claims = await this.jwt.verifyAsync<AuthUser & { channelId: number; communityId: number }>(token, { audience: "channel" });
    if (claims.channelId !== key.id || claims.communityId !== key.communityId) throw new ForbiddenException("凭证与频道不匹配");
    return this.sessionUser(claims);
  }

  async sessionUser(user: AuthUser): Promise<AuthUser> {
    const session = await this.prisma.authSession.findFirst({
      where: { id: user.sessionId, userId: user.sub, revokedAt: null, expiresAt: { gt: new Date() }, user: { status: "ACTIVE" } },
      select: { user: { select: { role: true, username: true } } },
    });
    if (!session) throw new ForbiddenException("会话已失效");
    return { sub: user.sub, sessionId: user.sessionId, ...session.user };
  }

  async history(user: AuthUser, key: ChannelKey, query: PaginationQueryDto) {
    const channel = await this.access(user, key);
    if (channel.kind === "VOICE") throw new BadRequestException("语音频道没有文字消息");
    const { page, pageSize, skip } = pagination(query);
    const where = { channelId: key.id, status: "PUBLISHED" as const };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.channelMessage.findMany({ where, orderBy: { id: "desc" }, include: { author }, skip, take: pageSize }),
      this.prisma.channelMessage.count({ where }),
    ]);
    return { items, total, page, pageSize };
  }

  async send(user: AuthUser, key: ChannelKey, value: unknown) {
    if (typeof value !== "string" || !value.trim() || value.length > 2000) {
      throw new BadRequestException("消息须填写且不超过 2000 字");
    }
    const channel = await this.access(user, key);
    if (channel.kind === "VOICE" || channel.muted || channel.community.status !== "NORMAL") {
      throw new ForbiddenException("当前无法发送文字消息");
    }
    const body = value.trim();
    const ref = { targetType: "CHANNEL_MESSAGE" as const, authorId: user.sub, communityId: key.communityId, sectionId: null };
    const decision = await this.moderation.evaluate(ref, { body });
    const message = await this.prisma.$transaction(async (tx) => {
      const current = await tx.channel.findFirst({ where: { id: key.id, active: true, kind: { not: "VOICE" }, community: { status: "NORMAL" } } });
      if (!current) throw new ConflictException("频道状态已变化");
      const message = await tx.channelMessage.create({
        data: { channelId: key.id, authorId: user.sub, body, status: this.moderation.contentStatus(decision) },
        include: { author },
      });
      await this.moderation.record(tx, { ...ref, targetId: message.id }, decision);
      return message;
    });
    if (message.status === "PUBLISHED") this.events.emit("message", key, { type: "message", message });
    return message;
  }

  async remove(user: AuthUser, key: ChannelKey, messageId: number, reason: string) {
    await this.permissions.assertCanManageCommunity(user, key.communityId);
    const message = await this.prisma.channelMessage.findFirst({ where: { id: messageId, channelId: key.id, channel: { communityId: key.communityId } } });
    if (!message) throw new NotFoundException("消息不存在");
    const result = await this.moderation.review(user, messageId, { targetType: "CHANNEL_MESSAGE", verdict: "DELETE", reason: reason.trim() });
    this.events.emit("message", key, { type: "message.deleted", messageId });
    return result;
  }

  private membership(user: AuthUser, communityId: number) {
    return this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: user.sub } }, select: { status: true, muted: true },
    });
  }
}
