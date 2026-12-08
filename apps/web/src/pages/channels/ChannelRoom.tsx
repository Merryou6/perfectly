import { useEffect, useRef, useState } from "react";
import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { Channel, ChannelMessage, CreateChannelMessageInput } from "@perfectly/contracts";
import { AttachmentEditor } from "@/components/media/AttachmentEditor";
import { DriveFilePicker } from "@/components/media/DriveFile";
import { MediaAttachment } from "@/components/media/MediaAttachment";
import { useUploads } from "@/components/media/useUploads";
import { channelsApi, subscribeChannel } from "@/services/channels";
import { confirmAction } from "@/services/navigation";
import { ApiError } from "@/services/transport";
import { fullDate } from "@/utils/date";
import { VoiceRoom } from "./VoiceRoom";

function mergeMessages(current: ChannelMessage[], incoming: ChannelMessage[]) {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) if (byId.get(item.id)?.status !== "DELETED") byId.set(item.id, item);
  return [...byId.values()].sort((first, second) => first.id - second.id);
}

export function ChannelRoom({ initialChannel, onEdit }: { initialChannel: Channel; onEdit: (channel: Channel) => void }) {
  const { id, type } = initialChannel;
  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [channel, setChannel] = useState<Channel>();
  const [before, setBefore] = useState<number | null>(null);
  const [connection, setConnection] = useState("正在连接");
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [onlineCount, setOnlineCount] = useState(0);
  const [revoked, setRevoked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [paging, setPaging] = useState(false);
  const session = useRef<AbortController>();

  function failed(err: unknown) {
    setError(err instanceof Error ? err.message : "频道连接中断");
    if (err instanceof ApiError && [401, 403, 404].includes(err.statusCode)) {
      setRevoked(true);
      setMessages([]);
      setChannel(undefined);
      setBefore(null);
      setConnection("未连接");
      session.current?.abort();
      return false;
    }
    setConnection("正在重连");
    return true;
  }

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    setRevoked(false);
    setError("");
    setConnection("正在连接");

    const load = async () => {
      try {
        const initial = type === "VOICE" ? { cursor: 0, items: [], olderBefore: null } :
          await channelsApi.history(id, undefined, controller.signal);
        if (controller.signal.aborted) return;
        setMessages(initial.items);
        setBefore(initial.olderBefore);
        subscribeChannel(id, initial.cursor, controller.signal, {
          onEvents: async (reply) => {
            let cursor: number | undefined;
            if (reply.requiresHistory && type !== "VOICE") {
              const fresh = await channelsApi.history(id, undefined, controller.signal);
              if (controller.signal.aborted) return;
              setMessages(fresh.items);
              setBefore(fresh.olderBefore);
              cursor = fresh.cursor;
            } else {
              const ordered = [...reply.events].sort((a, b) => a.sequence - b.sequence);
              setMessages((current) => mergeMessages(current, ordered.map(({ message }) => message)));
            }
            setChannel(reply.channel);
            setReason(reply.send.reason ?? "");
            setOnlineCount(reply.onlineCount);
            setConnection("已连接");
            setError("");
            return cursor;
          },
          onError: failed,
        });
      } catch (err) {
        if (!controller.signal.aborted && failed(err)) setConnection("未连接");
      }
    };
    void load();
    return () => controller.abort();
  }, [id, type, attempt]);

  const older = async () => {
    const controller = session.current;
    if (!before || !controller || paging) return;
    setPaging(true);
    try {
      const result = await channelsApi.history(id, before, controller.signal);
      if (controller.signal.aborted) return;
      setMessages((current) => mergeMessages(current, result.items));
      setBefore(result.olderBefore);
    } catch (err) {
      if (!controller.signal.aborted) failed(err);
    } finally {
      setPaging(false);
    }
  };

  const remove = async (message: ChannelMessage) => {
    const controller = session.current;
    if (!controller || !await confirmAction({ title: "删除消息", content: "消息删除后会从频道成员的视图移除。", confirmText: "删除" })) return;
    try {
      const result = await channelsApi.remove(id, message.id, controller.signal);
      if (!controller.signal.aborted) setMessages((current) => mergeMessages(current, [result]));
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "删除失败");
    }
  };

  return <section className="channel-room" aria-label={type === "VOICE" ? "语音频道" : "频道消息"}>
    <header className="channel-room__header">
      <h2>{channel?.name ?? initialChannel.name}</h2>
      <p role="status">{connection}{reason ? ` · ${reason}` : ""}</p>
      {connection === "已连接" && channel?.status === "OPEN" ? <p className="muted">{onlineCount} 人在线</p> : null}
      {channel?.actions.edit ? <button type="button" className="secondary-button" onClick={() => onEdit(channel)}>编辑频道</button> : null}
    </header>
    {channel?.description ? <p>{channel.description}</p> : null}
    {error ? <p className="form-error" role="alert">{error} {connection === "未连接" && !revoked
      ? <button type="button" className="text-button" onClick={() => setAttempt((value) => value + 1)}>重新连接</button> : null}</p> : null}
    {channel?.status === "OPEN" && channel.actions.enter && type !== "TEXT" ? <VoiceRoom channelId={id} /> : null}
    {before ? <button type="button" className="secondary-button" disabled={paging} onClick={() => void older()}>加载更早的消息</button> : null}
    {type !== "VOICE" ? <div className="channel-messages" aria-label="消息记录">{messages.map((message) => <article className="channel-message" key={message.id}>
      {message.status === "DELETED" ? <p>消息已删除</p> : <>
        <strong>{message.author?.displayName ?? "已注销用户"}</strong> <time>{fullDate(message.createdAt)}</time>
        {message.body ? <p>{message.body}</p> : null}
        {message.attachments.map(({ file, fileId, altText }) => <MediaAttachment key={fileId} file={file} altText={altText} active />)}
        {message.actions.remove && channel?.actions.edit ? <button type="button" className="text-button" onClick={() => void remove(message)}>删除消息</button> : null}
      </>}
    </article>)}</div> : null}
    {channel && !revoked && type !== "VOICE" ? <ChannelCompose channel={channel} disabled={connection !== "已连接" || !channel.actions.send}
      send={async (data) => {
        const controller = session.current;
        if (!controller || controller.signal.aborted) throw new Error("连接已关闭");
        const ack = await channelsApi.send(id, data, controller.signal);
        if (ack.clientRequestId !== data.clientRequestId || ack.message.channelId !== id) throw new Error("消息确认无效");
        setMessages((current) => mergeMessages(current, [ack.message]));
      }} /> : null}
  </section>;
}

function ChannelCompose({ channel, disabled, send }: {
  channel: Channel; disabled: boolean; send: (data: CreateChannelMessageInput) => Promise<void>;
}) {
  const uploads = useUploads("CHANNEL", false, channel.communityId);
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<CreateChannelMessageInput>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const submit = async () => {
    if (active.current || disabled || uploads.uploading) return;
    if (!pending && !body.trim() && !uploads.hasReadyAttachment) return;
    if (!pending && uploads.items.some(({ phase }) => phase !== "UPLOADED")) {
      setError("请重试或移除未就绪附件");
      return;
    }
    const data = pending ?? { clientRequestId: bytesToHex(randomBytes(16)), body: body.trim() || null, attachments: uploads.references };
    setPending(data);
    active.current = true;
    setSending(true);
    setError("");
    try {
      await send(data);
      setPending(undefined);
      setBody("");
      uploads.initialize();
    } catch (err) {
      setError(err instanceof Error ? err.message : "消息发送失败");
      if (err instanceof ApiError && err.statusCode === 422) setPending(undefined);
    } finally {
      active.current = false;
      setSending(false);
    }
  };

  return <form className="channel-compose" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label className="management-field">消息正文<textarea className="text-input" rows={3} maxLength={2000}
      placeholder="发送文字消息" value={body} disabled={disabled || Boolean(pending)} onChange={(event) => setBody(event.target.value)} /></label>
    <AttachmentEditor uploads={uploads} disabled={disabled || Boolean(pending)} enableVoice />
    <DriveFilePicker communityId={channel.communityId} disabled={disabled || Boolean(pending)} onSelect={uploads.addReference} />
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    {pending ? <p role="status">{sending ? "等待确认" : "消息待重试"}</p> : null}
    <button className="primary-button" type="submit" disabled={disabled || sending || uploads.uploading || (!pending && !body.trim() && !uploads.hasReadyAttachment)}>
      {pending && !sending ? "重试发送" : "发送"}
    </button>
    {pending && !sending ? <button type="button" className="secondary-button" onClick={() => setPending(undefined)}>继续编辑</button> : null}
  </form>;
}
