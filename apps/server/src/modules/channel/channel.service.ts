import { HookService } from "../hooks/hook.service";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { EventEmitter } from "node:events";
import type { ChannelType } from "@perfectly/contracts";
import { PermissionService } from "../../common/permissions/permission.service";
import { pagination } from "../../common/query";
import type { ChannelHistoryQueryDto } from "./channel-history.dto";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { attachmentData, FileService } from "../file/file.service";
import { ModerationService } from "../moderation/moderation.service";
import { issueVoiceIce } from "./voice-ice";

const author = { select: { id: true, username: true, displayName: true, avatarUrl: true } };
const messageInclude = {
  author, attachments: { orderBy: { displayOrder: "asc" }, select: { file: true } },
} as const satisfies Prisma.ChannelMessageInclude;
type Message = Prisma.ChannelMessageGetPayload<{ include: typeof messageInclude }>;
type MessageInput = { body?: unknown; fileIds?: unknown; clientRequestId?: string };

function describeMessage(message: Message, key: { communityId: number; id: number }) {
  const { attachments, ...data } = message;
  return {
    ...data,
    attachments: attachments.map(({ file }) => {
      const data = attachmentData(file);
      return { ...data, url: data.available ? `/api/v1/communities/${key.communityId}/channels/${key.id}/files/${file.id}` : null };
    }),
  };
}
type ChannelInput = { name?: string; description?: string; kind?: ChannelType; memberOnly?: boolean; active?: boolean };
type ChannelKey = Pick<Prisma.ChannelGetPayload<{}>, "id" | "communityId">;

@Injectable()
export class ChannelService {
  readonly events = new EventEmitter();

  constructor(
    private readonly prisma: PrismaService, private readonly permissions: PermissionService,
    private readonly moderation: ModerationService, private readonly jwt: JwtService, private readonly config: ConfigService,
    private readonly files: FileService, private readonly hooks: HookService,
  ) {
    this.moderation.events.on("channel.review", (id: number) => {
      void this.broadcastReview(id).catch(() => undefined);
    });
    this.files.events.on("attachment.changed", (moderationId: number) => {
      void this.broadcastAttachmentChange(moderationId).catch(() => undefined);
    });
  }

  async list(user: AuthUser, communityId: number, manage: boolean) {
    if (manage) await this.permissions.assertCanManageCommunity(user, communityId);
    const community = await this.prisma.community.findUnique({ where: { id: communityId }, select: { ownerId: true } });
    if (!community) throw new NotFoundException("社区不存在");
    if (!manage) await this.permissions.assertCanReadCommunity(user, communityId);
    return this.prisma.channel.findMany({
      where: { communityId, active: manage ? undefined : true },
      orderBy: { id: "asc" },
    });
  }

  canManage(user: AuthUser, communityId: number) {
    return this.permissions.canManageCommunity(user, communityId);
  }

  voiceUsers(ids: number[]) {
    return this.prisma.user.findMany({ where: { id: { in: ids }, status: "ACTIVE" }, ...author });
  }

  async directory(user: AuthUser, communityId: number) {
    await this.permissions.assertCanReadCommunity(user, communityId);
    const canManage = await this.canManage(user, communityId);
    const [items, community] = await Promise.all([
      this.list(user, communityId, canManage),
      this.prisma.community.findUnique({ where: { id: communityId }, select: {
        id: true, name: true, channelGroups: { orderBy: { id: "asc" } },
      } }),
    ]);
    if (!community) throw new NotFoundException("社区不存在");
    const { channelGroups, ...summary } = community;
    const visibleGroups = new Set(items.map(({ groupId }) => groupId));
    return { community: summary, items, groups: canManage ? channelGroups : channelGroups.filter(({ id }) => visibleGroups.has(id)), canManage };
  }

  async saveGroup(user: AuthUser, communityId: number, rawName: string, groupId?: number) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const name = rawName.trim();
    if (!name) throw new BadRequestException("分组名称不能为空");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const group = groupId === undefined ? await tx.channelGroup.create({ data: { communityId, name } })
          : await tx.channelGroup.update({ where: { id: groupId, communityId }, data: { name } });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: group.id,
          action: groupId === undefined ? "CREATE_CHANNEL_GROUP" : "UPDATE_CHANNEL_GROUP" } });
        return group;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") throw new ConflictException("该分组名称已存在");
        if (error.code === "P2025") throw new NotFoundException("频道分组不存在");
      }
      throw error;
    }
  }

  async save(user: AuthUser, communityId: number, dto: ChannelInput, target: { id: number } | { groupId: number }) {
    await this.permissions.assertCanManageCommunity(user, communityId);
    const name = dto.name?.trim();
    if (("groupId" in target || dto.name !== undefined) && !name) throw new BadRequestException("频道名称不能为空");
    try {
      return await this.prisma.$transaction(async (tx) => {
        const data = { name, description: dto.description?.trim(), kind: dto.kind, memberOnly: dto.memberOnly, active: dto.active };
        const channel = "groupId" in target
          ? await tx.channel.create({ data: { ...data, name: name!, communityId, groupId: target.groupId } })
          : await tx.channel.update({ where: { id: target.id, communityId }, data });
        await tx.auditLog.create({ data: { actorId: user.sub, communityId, targetId: channel.id, action: "SAVE_CHANNEL" } });
        return channel;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002") throw new ConflictException("该频道名称已存在");
        if (error.code === "P2003" || error.code === "P2025") throw new NotFoundException("频道或分组不存在");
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
    await this.permissions.assertCanReadCommunity(user, communityId);
    return { ...channel, muted: member?.muted ?? false };
  }

  async roomTicket(user: AuthUser, key: ChannelKey) {
    const channel = await this.access(user, key);
    return {
      token: this.jwt.sign({ ...user, channelId: key.id, communityId: key.communityId }, { audience: "channel", expiresIn: "45s" }),
      path: `/ws/communities/${key.communityId}/channels/${key.id}`,
      expiresIn: 45, kind: channel.kind,
    };
  }

  voiceIce(user: AuthUser, key: ChannelKey) {
    return issueVoiceIce(
      this.config.get<string>("WEBRTC_ICE_URLS", ""),
      this.config.get<string>("WEBRTC_TURN_SECRET"),
      this.config.get<string>("WEBRTC_TURN_TTL_SECONDS"),
      { userId: user.sub, roomId: key.id },
    );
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

  async history(user: AuthUser, key: ChannelKey, query: ChannelHistoryQueryDto) {
    const channel = await this.access(user, key);
    if (channel.kind === "VOICE") throw new BadRequestException("语音频道没有文字消息");
    const { beforeId } = query;
    if (beforeId !== undefined && query.page !== undefined) throw new BadRequestException("不能同时指定历史页码与游标");
    const { page, pageSize, skip } = pagination(query);
    const where = { channelId: key.id, status: "PUBLISHED" as const };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.channelMessage.findMany({
        // A strict ID boundary works even if moderation hides the cursor message itself.
        where: beforeId === undefined ? where : { ...where, id: { lt: beforeId } },
        orderBy: { id: "desc" }, include: messageInclude,
        skip: beforeId === undefined ? skip : undefined, take: pageSize + 1,
      }),
      this.prisma.channelMessage.count({ where }),
    ]);
    const items = rows.slice(0, pageSize);
    return { items: items.map((message) => describeMessage(message, key)), total, page, pageSize,
      nextBeforeId: rows.length > pageSize ? items[items.length - 1].id : null };
  }

  private readonly requests = new Map<string, { input: string; expires: number; result: Promise<ReturnType<typeof describeMessage>> }>();
  async send(user: AuthUser, key: ChannelKey, input: MessageInput, editId?: number) {
    const request = input.clientRequestId;
    if (editId !== undefined || request === undefined) return this.sendOnce(user, key, input, editId);
    if (typeof request !== "string" || !request.trim() || request.length > 64) throw new BadRequestException("消息请求编号无效");
    const now = Date.now();
    for (const [id, item] of this.requests) {
      if (item.expires > now && this.requests.size < 2048) break;
      this.requests.delete(id);
    }
    const id = [key.communityId, key.id, user.sub, request].join(":");
    const previous = this.requests.get(id);
    const signature = JSON.stringify([input.body, input.fileIds]);
    if (previous) {
      await this.access(user, key);
      if (previous.input !== signature) throw new ConflictException("消息请求编号已用于其他内容");
      return previous.result;
    }
    const result = this.sendOnce(user, key, input);
    this.requests.set(id, { input: signature, result, expires: now + 120000 });
    try { return await result; }
    catch (error) { this.requests.delete(id); throw error; }
  }

  private async sendOnce(user: AuthUser, key: ChannelKey, input: MessageInput, editId?: number) {
    const channel = await this.access(user, key);
    if (channel.kind === "VOICE" || channel.muted || channel.community.status !== "NORMAL") {
      throw new ForbiddenException("当前无法发送频道消息");
    }
    const previous = editId === undefined ? null : await this.prisma.channelMessage.findFirst({
      where: { id: editId, channelId: key.id, status: { in: ["PENDING", "PUBLISHED"] } }, include: messageInclude,
    });
    if (editId !== undefined && !previous) throw new NotFoundException("消息不存在或无法编辑");
    if (previous && previous.authorId !== user.sub) throw new ForbiddenException("只能编辑自己的频道消息");
    if (input.body !== undefined && (typeof input.body !== "string" || input.body.length > 2000)) {
      throw new BadRequestException("消息最多 2000 字");
    }
    const body = input.body === undefined ? previous?.body ?? "" : (input.body as string).trim();
    const oldFiles = previous?.attachments.map(({ file }) => file.id) ?? [];
    let fileIds = oldFiles;
    if (input.fileIds !== undefined) {
      if (!Array.isArray(input.fileIds) || input.fileIds.length > 20
        || input.fileIds.some((id) => typeof id !== "string" || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id))) {
        throw new BadRequestException("附件必须为最多 20 个有效文件 ID");
      }
      fileIds = [...new Set(input.fileIds as string[])];
    }
    if (!body && !fileIds.length) throw new BadRequestException("消息正文和附件至少填写一项");
    if (!previous && body) {
      await this.files.attachable(this.prisma, fileIds, key.communityId, user.sub, oldFiles);
      const denied = await this.hooks.dispatch(key.communityId, "BEFORE_MESSAGE_SEND", { actor: user, channel, message: { id: null, text: body } });
      if (denied) throw new ForbiddenException(denied);
    }
    const ref = { targetType: "CHANNEL_MESSAGE" as const, authorId: user.sub, communityId: key.communityId, sectionId: null };
    const message = await this.prisma.$transaction(async (tx) => {
      const current = await tx.channel.findFirst({ where: { id: key.id, active: true, kind: { not: "VOICE" }, community: { status: "NORMAL" } }, include: { community: true } });
      if (!current) throw new ConflictException("频道状态已变化");
      const membership = await tx.communityMember.findUnique({ where: { communityId_userId: { communityId: key.communityId, userId: user.sub } } });
      if (membership?.muted || membership?.status !== "APPROVED") {
        throw new ForbiddenException("频道访问权限已变化");
      }
      await this.files.attachable(tx, fileIds, key.communityId, user.sub, oldFiles);
      const status = "PUBLISHED";
      const attachments = fileIds.map((fileId, displayOrder) => ({ fileId, displayOrder }));
      let saved: Message;
      if (previous) {
        const updated = await tx.channelMessage.updateMany({
          where: { id: previous.id, status: previous.status, updatedAt: previous.updatedAt }, data: { body, status },
        });
        if (!updated.count) throw new ConflictException("消息已更新，请刷新后重试");
        await tx.channelMessageAttachment.deleteMany({ where: { messageId: previous.id } });
        await tx.channelMessageAttachment.createMany({ data: attachments.map((file) => ({ ...file, messageId: previous.id })) });
        saved = await tx.channelMessage.findUniqueOrThrow({ where: { id: previous.id }, include: messageInclude });
      } else {
        saved = await tx.channelMessage.create({
          data: { channelId: key.id, authorId: user.sub, body, status, attachments: { create: attachments } },
          include: messageInclude,
        });
      }
      await this.moderation.record(tx, { ...ref, targetId: saved.id }, {
        verdict: "PASS", source: "RULE", reason: "频道消息即时发布", hitRules: [],
      });
      return describeMessage(saved, key);
    }, { isolationLevel: "Serializable" });
    this.events.emit("message", key, { type: previous ? "message.updated" : "message", message });
    if (!previous && body) await this.hooks.dispatch(key.communityId, "AFTER_MESSAGE_SEND", { actor: user, channel, message: { id: message.id, text: body } });
    return message;
  }

  async attachment(user: AuthUser, key: ChannelKey, id: string) {
    await this.access(user, key);
    const stored = await this.files.channelContent(key.id, id);
    if (stored.file.kind === "FILE") await this.files.assertExplicitDownload(user, stored.file);
    return stored;
  }

  private async broadcastAttachmentChange(moderationId: number) {
    let after = 0;
    while (true) {
      const messages = await this.prisma.channelMessage.findMany({
        where: { id: { gt: after }, status: "PUBLISHED", attachments: { some: { file: { moderationId } } } },
        orderBy: { id: "asc" }, take: 50,
        include: { ...messageInclude, channel: { select: { id: true, communityId: true } } },
      });
      if (!messages.length) return;
      for (const { channel, ...message } of messages) {
        this.events.emit("message", channel, { type: "message.updated", message: describeMessage(message, channel) });
        after = message.id;
      }
      if (messages.length < 50) return;
    }
  }

  private async broadcastReview(id: number) {
    const message = await this.prisma.channelMessage.findUnique({
      where: { id }, include: { ...messageInclude, channel: { select: { communityId: true, id: true } } },
    });
    if (!message) return;
    const key = message.channel;
    if (message.status === "PUBLISHED") {
      const { channel, ...content } = message;
      this.events.emit("message", key, { type: "message.updated", message: describeMessage(content, key) });
    } else {
      this.events.emit("message", key, { type: "message.deleted", messageId: id });
    }
  }

  async remove(user: AuthUser, key: ChannelKey, messageId: number, reason: string) {
    await this.permissions.assertCanManageCommunity(user, key.communityId);
    const message = await this.prisma.channelMessage.findFirst({ where: { id: messageId, channelId: key.id, channel: { communityId: key.communityId } } });
    if (!message) throw new NotFoundException("消息不存在");
    return this.moderation.review(user, messageId, { targetType: "CHANNEL_MESSAGE", verdict: "DELETE", reason: reason.trim() });
  }

  private membership(user: AuthUser, communityId: number) {
    return this.prisma.communityMember.findUnique({
      where: { communityId_userId: { communityId, userId: user.sub } }, select: { status: true, muted: true },
    });
  }
}
