import type { Channel, ChannelDirectory, ChannelEvents, ChannelGroup, ChannelGroupInput, ChannelMessage, CreateChannelInput, CreateChannelMessageInput, UpdateChannelInput, User, VoiceChannelAdmission } from "@perfectly/contracts";
import type { MockState } from "./fixtures";
import { body, canManage, communityById, canEnterChannel, inputText, membershipOf, MockError, paginate, positiveInt, sessionAccount, type MockContext, type MockRoute } from "./router";
import { describeAttachments, readAttachmentInput } from "./files";
import { evaluateSubmission } from "./moderation-engine";

const retentionMs = 30 * 24 * 60 * 60 * 1000;
const retained = (createdAt: string) => Date.parse(createdAt) >= Date.now() - retentionMs;
const presence = new WeakMap<MockState, Map<number, Map<number, number>>>();

function touchPresence(state: MockState, channel: Channel, userId: number) {
  const rooms = presence.get(state) ?? new Map<number, Map<number, number>>();
  presence.set(state, rooms);
  const now = Date.now();
  for (const [id, clients] of rooms) {
    for (const [userId, expiry] of clients) {
      const user = state.accounts.find((account) => account.user.id === userId)?.user;
      if (expiry <= now || user?.status !== "ACTIVE" || (id === channel.id && !canEnterChannel(state, channel, user))) clients.delete(userId);
    }
    if (!clients.size) rooms.delete(id);
  }
  const clients = rooms.get(channel.id) ?? new Map<number, number>();
  if (channel.status === "CLOSED") {
    rooms.delete(channel.id);
    return 0;
  }
  clients.set(userId, now + 4000);
  rooms.set(channel.id, clients);
  return clients.size;
}

function requestedChannel({ state, params }: MockContext) {
  const channel = state.channels?.find(({ id }) => id === positiveInt(params[1]));
  if (!channel) throw new MockError(404, "频道不存在");
  communityById(state, channel.communityId);
  return channel;
}

function viewChannel(state: MockState, channel: Channel, user: User): Channel {
  const edit = canManage(state, channel.communityId, user);
  const enter = canEnterChannel(state, channel, user);
  const send = enter && channel.type !== "VOICE" && channel.status === "OPEN" && !membershipOf(state, channel.communityId, user.id)?.postingRestricted &&
    !state.mutedCommenters?.[`${channel.communityId}:${user.id}`];
  return { ...channel, actions: { edit, enter, send, close: edit && channel.status === "OPEN" } };
}

function readChannel(context: MockContext) {
  const { user } = sessionAccount(context).account;
  const channel = viewChannel(context.state, requestedChannel(context), user);
  if (!channel.actions.enter) throw new MockError(403, "频道访问权限已撤销");
  return { channel, user };
}

function readVoiceAdmission(context: MockContext): VoiceChannelAdmission {
  const { channel, user } = readChannel(context);
  if (channel.type === "TEXT" || channel.status !== "OPEN") throw new MockError(403, "频道语音已关闭");
  return { channelId: channel.id, user: describeAuthor(user), canRemove: channel.actions.edit };
}

function messageView(state: MockState, channel: Channel, message: ChannelMessage, viewer: User) {
  const own = message.author?.id === viewer.id;
  return {
    ...message, clientRequestId: own ? message.clientRequestId : undefined,
    attachments: describeAttachments(state, message.attachments, channel.communityId) ?? [],
    actions: { remove: channel.actions.edit && message.status !== "DELETED" },
  };
}

function describeAuthor({ id, username, displayName, avatarUrl, avatarFileId }: User) {
  return { id, username, displayName, avatarUrl, avatarFileId };
}

function readSettings(context: MockContext, communityId: number, editingId?: number) {
  const { name: rawName, description, memberOnly, status } = body<UpdateChannelInput>(context.request);
  const name = inputText(rawName, 40, "频道名称");
  if (!name || typeof memberOnly !== "boolean" || (editingId && status !== "OPEN" && status !== "CLOSED")) {
    throw new MockError(400, "请填写频道名称及准入规则");
  }
  if (context.state.channels?.some((item) => item.id !== editingId && item.communityId === communityId && item.name === name)) {
    throw new MockError(409, "频道名称已存在");
  }
  return { name, description: inputText(description, 255, "频道说明"), memberOnly, status };
}

function recordEvent(state: MockState, message: ChannelMessage) {
  const events = state.channelEvents ??= [];
  events.push({ sequence: state.nextId++, messageId: message.id, channelId: message.channelId });
  if (events.length > 500) events.splice(0, events.length - 500);
}

function beforeValue(query: URLSearchParams, name: string) {
  const value = query.get(name);
  return value === null ? undefined : positiveInt(value);
}

function readDirectory(context: MockContext): ChannelDirectory<Channel> {
  const { state, params } = context;
  const { id, name } = communityById(state, positiveInt(params[1]));
  const { user } = sessionAccount(context).account;
  const manager = canManage(state, id, user);
  const items = (state.channels ?? []).filter((item) => item.communityId === id)
    .map((item) => viewChannel(state, item, user)).filter((item) => manager || (item.actions.enter && item.status === "OPEN"));
  const visibleGroups = new Set(items.map(({ groupId }) => groupId));
  const groups = (state.channelGroups ?? []).filter((group) => group.communityId === id && (manager || visibleGroups.has(group.id)));
  return { community: { id, name }, groups, items, canManage: manager };
}

function saveGroup(context: MockContext) {
  const { state, params, request } = context;
  const { id: communityId } = communityById(state, positiveInt(params[1]));
  const { user } = sessionAccount(context).account;
  if (!canManage(state, communityId, user)) throw new MockError(403, "只有社区管理员可以管理分组");
  const name = inputText(body<ChannelGroupInput>(request).name, 40, "分组名称");
  if (!name) throw new MockError(400, "分组名称不能为空");
  const groups = state.channelGroups ??= [];
  const id = params[2] === undefined ? undefined : positiveInt(params[2]);
  const existing = groups.find((group) => group.communityId === communityId && group.id === id);
  if (id !== undefined && !existing) throw new MockError(404, "频道分组不存在");
  if (groups.some((group) => group.communityId === communityId && group.id !== id && group.name === name)) throw new MockError(409, "该分组名称已存在");
  if (existing) {
    existing.name = name;
    return existing;
  }
  const group: ChannelGroup = { id: state.nextId++, communityId, name };
  groups.push(group);
  return group;
}

export const channelRoutes: MockRoute[] = [
  ["GET", /^\/communities\/(\d+)\/channels$/, (context) => {
    const { items, canManage } = readDirectory(context);
    return { ...paginate(items, context.query), canManage };
  }],
  ["GET", /^\/communities\/(\d+)\/channel-directory$/, readDirectory],
  ["POST", /^\/communities\/(\d+)\/channel-groups$/, saveGroup],
  ["PATCH", /^\/communities\/(\d+)\/channel-groups\/(\d+)$/, saveGroup],
  ["POST", /^\/communities\/(\d+)\/channels$/, (context) => {
    const { state, params } = context;
    const community = communityById(state, positiveInt(params[1]));
    const { user } = sessionAccount(context).account;
    if (!canManage(state, community.id, user)) throw new MockError(403, "只有社区管理员可以创建频道");
    const settings = readSettings(context, community.id);
    const { groupId, type = "TEXT" } = body<CreateChannelInput>(context.request);
    if (!Number.isSafeInteger(groupId) || groupId < 1) throw new MockError(400, "请选择频道分组");
    if (!state.channelGroups?.some((group) => group.id === groupId && group.communityId === community.id)) throw new MockError(404, "频道分组不存在");
    if (type !== "TEXT" && type !== "VOICE") throw new MockError(400, "频道类型无效");
    const channel: Channel = { ...settings, id: state.nextId++, communityId: community.id, groupId,
      status: "OPEN", type, createdAt: new Date().toISOString(),
      actions: { edit: true, close: true, enter: true, send: true } };
    (state.channels ??= []).push(channel);
    return viewChannel(state, channel, user);
  }],
  ["PATCH", /^\/channels\/(\d+)$/, (context) => {
    const channel = requestedChannel(context);
    const { user } = sessionAccount(context).account;
    if (!canManage(context.state, channel.communityId, user)) throw new MockError(403, "只有社区管理员可以修改频道");
    Object.assign(channel, readSettings(context, channel.communityId, channel.id));
    return viewChannel(context.state, channel, user);
  }],
  ["GET", /^\/channels\/(\d+)\/messages$/, (context) => {
    const { channel, user } = readChannel(context);
    if (channel.type === "VOICE") throw new MockError(404, "此频道没有文字消息");
    const before = beforeValue(context.query, "before");
    const rows = (context.state.channelMessages ?? []).filter((item) =>
      item.channelId === channel.id && retained(item.createdAt) && (!before || item.id < before))
      .sort((a, b) => b.id - a.id);
    const items = rows.slice(0, 20).reverse().map((item) => messageView(context.state, channel, item, user));
    return { items, olderBefore: rows.length > items.length ? items[0].id : null, cursor: context.state.nextId - 1 };
  }],
  ["GET", /^\/channels\/(\d+)\/events$/, (context): ChannelEvents => {
    const { channel, user } = readChannel(context);
    const { state, query } = context;
    const after = beforeValue(query, "after") ?? 0;
    const cursor = state.nextId - 1;
    const all = state.channelEvents ?? [];
    const requiresHistory = all.length === 500 && after < all[0].sequence;
    const events = requiresHistory ? [] : all.filter((event) => event.channelId === channel.id && event.sequence > after)
      .flatMap((event) => {
        const message = state.channelMessages?.find(({ id }) => id === event.messageId);
        return message && retained(message.createdAt) ? [{ sequence: event.sequence, message: messageView(state, channel, message, user) }] : [];
      });
    return { channel, cursor, events, requiresHistory, onlineCount: touchPresence(state, channel, user.id), send: {
      allowed: channel.actions.send,
      reason: channel.status === "CLOSED" ? "频道已关闭" : channel.actions.send || channel.type === "VOICE" ? undefined : "你在此社区已被禁言",
    } };
  }],
  ["POST", /^\/channels\/(\d+)\/messages$/, (context) => {
    const { channel, user } = readChannel(context);
    const { state, request } = context;
    if (!channel.actions.send) throw new MockError(403, channel.status === "CLOSED" ? "频道已关闭" : "你在此社区已被禁言");
    const { clientRequestId: rawId, body: rawBody, attachments: input } = body<CreateChannelMessageInput>(request);
    const clientRequestId = inputText(rawId, 80, "客户端请求 ID");
    if (!clientRequestId) throw new MockError(400, "客户端请求 ID 不能为空");
    const rows = state.channelMessages = (state.channelMessages ?? []).filter(({ createdAt }) => retained(createdAt));
    const existing = rows.find((item) => item.channelId === channel.id && item.author?.id === user.id && item.clientRequestId === clientRequestId);
    if (existing) return { clientRequestId, message: messageView(state, channel, existing, user) };
    const text = rawBody === null ? null : inputText(rawBody, 2000, "消息正文") || null;
    const attachments = readAttachmentInput(state, input, user.id, { communityId: channel.communityId, purpose: "CHANNEL" });
    if (!text && !attachments.length) throw new MockError(400, "请填写正文或添加已就绪附件");
    const evaluation = evaluateSubmission(state, channel.communityId, text ?? "", false, context.moderationScenario);
    if (evaluation.result !== "PUBLISHED") throw new MockError(422, "频道消息未通过内容检查，请修改后重试");
    const message: ChannelMessage = {
      id: state.nextId++, channelId: channel.id, clientRequestId, author: describeAuthor(user), body: text,
      attachments, createdAt: new Date().toISOString(), status: "PUBLISHED", actions: { remove: false },
    };
    rows.push(message);
    recordEvent(state, message);
    touchPresence(state, channel, user.id);
    return { clientRequestId, message: messageView(state, channel, message, user) };
  }],
  ["DELETE", /^\/channels\/(\d+)\/messages\/(\d+)$/, (context) => {
    const { channel, user } = readChannel(context);
    if (!channel.actions.edit) throw new MockError(403, "没有删除消息的权限");
    const id = positiveInt(context.params[2]);
    const message = context.state.channelMessages?.find((item) => item.id === id && item.channelId === channel.id && retained(item.createdAt));
    if (!message) throw new MockError(404, "消息不存在");
    if (message.status !== "DELETED") {
      Object.assign(message, { status: "DELETED", body: null, attachments: [] });
      recordEvent(context.state, message);
    }
    return messageView(context.state, channel, message, user);
  }],
  ["GET", /^\/channels\/(\d+)\/voice$/, readVoiceAdmission],
  ["POST", /^\/channels\/(\d+)\/voice\/remove$/, (context) => {
    const admission = readVoiceAdmission(context);
    if (!admission.canRemove) throw new MockError(403, "没有移出语音成员的权限");
    const peerId = inputText(body<{ peerId: string }>(context.request).peerId, 64, "连接 ID");
    if (!/^[a-f0-9]{32}$/.test(peerId)) throw new MockError(400, "连接 ID 无效");
    return { peerId };
  }],
];
