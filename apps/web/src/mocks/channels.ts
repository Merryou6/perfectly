import type { Channel, ChannelMessage, ChannelMessagePage, ChannelPage, CreateChannelInput, CreateChannelMessageInput, UpdateChannelInput } from "@perfectly/contracts";
import { body, canManage, communityById, inputText, membershipOf, MockError, paginate, positiveInt, sessionAccount, type MockRoute } from "./router";
import { describeAttachments, readAttachmentInput } from "./files";

function channelOf(state: import("./fixtures").MockState, id: number) {
  const channel = state.channels?.find((item) => item.id === id);
  if (!channel) throw new MockError(404, "频道不存在");
  return channel;
}

function access(state: import("./fixtures").MockState, channel: Channel, userId: number) {
  const community = communityById(state, channel.communityId);
  const member = membershipOf(state, community.id, userId);
  return canManage(state, community.id, state.accounts.find(({ user }) => user.id === userId)!.user) || member?.status === "APPROVED";
}

function messageView(state: import("./fixtures").MockState, message: ChannelMessage) {
  return { ...message, attachments: describeAttachments(state, message.attachments) ?? [] };
}

export const channelRoutes: MockRoute[] = [
  ["GET", /^\/communities\/(\d+)\/channels$/, (context): ChannelPage => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    if (!access(context.state, { communityId: community.id } as Channel, account.user.id)) throw new MockError(403, "没有频道访问权限");
    return paginate((context.state.channels ?? []).filter((item) => item.communityId === community.id), context.query);
  }],
  ["POST", /^\/communities\/(\d+)\/channels$/, (context): Channel => {
    const community = communityById(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    if (!canManage(context.state, community.id, account.user)) throw new MockError(403, "只有管理员可以创建频道");
    const input = body<CreateChannelInput>(context.request);
    const name = inputText(input.name, 40, "频道名称");
    if (!input.type || !["TEXT", "VOICE", "MIXED"].includes(input.type)) throw new MockError(400, "频道类型无效");
    if ((context.state.channels ?? []).some((item) => item.communityId === community.id && item.name === name && item.status === "OPEN")) throw new MockError(409, "频道名称已存在");
    const channel: Channel = { id: context.state.nextId++, communityId: community.id, name, description: inputText(input.description ?? "", 200, "频道说明"), type: input.type, status: "OPEN", memberOnly: Boolean(input.memberOnly), createdAt: new Date().toISOString(), actions: { edit: true, close: true, send: true, enter: true } };
    (context.state.channels ??= []).push(channel);
    return channel;
  }],
  ["PATCH", /^\/channels\/(\d+)$/, (context): Channel => {
    const channel = channelOf(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    if (!canManage(context.state, channel.communityId, account.user)) throw new MockError(403, "只有管理员可以修改频道");
    const input = body<UpdateChannelInput>(context.request);
    channel.name = inputText(input.name, 40, "频道名称");
    channel.description = inputText(input.description ?? "", 200, "频道说明");
    channel.type = input.type;
    channel.memberOnly = Boolean(input.memberOnly);
    if (input.status) channel.status = input.status;
    return channel;
  }],
  ["GET", /^\/channels\/(\d+)\/messages$/, (context): ChannelMessagePage => {
    const channel = channelOf(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    if (!access(context.state, channel, account.user.id)) throw new MockError(403, "没有频道访问权限");
    return { ...paginate((context.state.channelMessages ?? []).filter((item) => item.channelId === channel.id && item.status !== "DELETED").map((item) => messageView(context.state, item)), context.query), items: [...paginate((context.state.channelMessages ?? []).filter((item) => item.channelId === channel.id && item.status !== "DELETED"), context.query).items].reverse().map((item) => messageView(context.state, item)) };
  }],
  ["POST", /^\/channels\/(\d+)\/messages$/, (context): { clientRequestId: string; message: ChannelMessage } => {
    const channel = channelOf(context.state, positiveInt(context.params[1]));
    const account = sessionAccount(context).account;
    if (channel.status !== "OPEN") throw new MockError(409, "频道已关闭");
    if (!access(context.state, channel, account.user.id)) throw new MockError(403, "没有发送权限");
    const input = body<CreateChannelMessageInput>(context.request);
    const clientRequestId = inputText(input.clientRequestId, 80, "客户端请求 ID");
    const existing = (context.state.channelMessages ?? []).find((item) => item.channelId === channel.id && item.clientRequestId === clientRequestId);
    if (existing) return { clientRequestId, message: messageView(context.state, existing) };
    const bodyText = input.body === null ? null : inputText(input.body, 2000, "消息正文");
    const attachments = readAttachmentInput(context.state, input.attachments ?? [], account.user.id, [], undefined, channel.communityId, "POST");
    if (!bodyText && !attachments.length) throw new MockError(400, "消息正文或附件至少填写一项");
    const message: ChannelMessage = { id: context.state.nextId++, channelId: channel.id, clientRequestId, author: account.user, body: bodyText, attachments, createdAt: new Date().toISOString(), status: "PUBLISHED", actions: { remove: canManage(context.state, channel.communityId, account.user) } };
    (context.state.channelMessages ??= []).push(message);
    return { clientRequestId, message: messageView(context.state, message) };
  }],
  ["DELETE", /^\/channels\/(\d+)\/messages\/(\d+)$/, (context) => {
    const message = (context.state.channelMessages ?? []).find((item) => item.id === positiveInt(context.params[2]));
    if (!message) throw new MockError(404, "消息不存在");
    const account = sessionAccount(context).account;
    const channel = channelOf(context.state, message.channelId);
    if (!canManage(context.state, channel.communityId, account.user)) throw new MockError(403, "没有删除消息的权限");
    message.status = "DELETED";
    message.body = null;
    message.attachments = [];
    return messageView(context.state, message);
  }],
];
