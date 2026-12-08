import { useEffect, useRef, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { PageFrame } from "@/components/PageFrame";
import { PageState } from "@/components/PageState";
import { SessionState } from "@/components/SessionState";
import { channelsApi, channelsAvailable, createChannelClient } from "@/services/channels";
import { useAuthStore } from "@/store/auth";
import type { Channel, ChannelMessage } from "@perfectly/contracts";
import "./index.css";
export default function ChannelsPage() {
  const { params } = useRouter(); const { token, user } = useAuthStore(); const communityId = Number(params.communityId || 1);
  const [channels, setChannels] = useState<Channel[]>([]); const [channel, setChannel] = useState<Channel | null>(null); const [messages, setMessages] = useState<ChannelMessage[]>([]); const [body, setBody] = useState(""); const [error, setError] = useState(""); const client = useRef<ReturnType<typeof createChannelClient> | null>(null);
  const load = async (selected?: Channel) => { try { const result = await channelsApi.list(communityId); setChannels(result.items); const next = selected ?? result.items[0]; setChannel(next ?? null); if (next) setMessages((await channelsApi.history(next.id)).items); } catch (err) { setError(err instanceof Error ? err.message : "频道加载失败"); } };
  useEffect(() => { if (token) void load(); return () => client.current?.abort(); }, [token, communityId]);
  if (!token) return <PageFrame><SessionState allowSwitch /></PageFrame>; if (!channelsAvailable) return <PageFrame><PageState kind="error" title="频道服务尚未接入" /></PageFrame>;
  const send = async () => { if (!channel || !body.trim()) return; const active = client.current ?? (client.current = createChannelClient(channel.id)); const clientRequestId = active.requestId(); const text = body; setBody(""); try { const ack = await channelsApi.send(channel.id, { clientRequestId, body: text, attachments: [] }, active.signal); if (active.isActive()) setMessages((items) => items.some((item) => item.id === ack.message.id) ? items : [...items, ack.message]); } catch (err) { setBody(text); setError(err instanceof Error ? err.message : "消息发送失败"); } };
  return <PageFrame className="channels-page"><header className="channels-header"><button className="secondary-button" onClick={() => Taro.navigateBack()}>返回</button><h1>文字频道</h1><span className="connection-status">{channel ? "已连接" : "未连接"}</span></header><div className="channels-layout"><nav className="channel-list">{channels.map((item) => <button key={item.id} className={item.id === channel?.id ? "selected" : ""} onClick={() => { client.current?.abort(); client.current = null; void load(item); }}>{item.name}<small>{item.status === "OPEN" ? "开放" : "已关闭"}</small></button>)}</nav><section className="channel-room">{channel ? <><h2>{channel.name}</h2><div className="message-list">{messages.map((message) => <article key={message.id} className="channel-message"><strong>{message.author?.displayName ?? "已删除用户"}</strong><p>{message.body ?? "消息已删除"}</p><time>{new Date(message.createdAt).toLocaleTimeString()}</time></article>)}</div><div className="channel-compose"><textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="发送文字消息" /><button className="primary-button" onClick={() => void send()}>发送</button></div></> : <p className="empty-state">当前没有可进入的频道。</p>}</section></div>{error ? <p className="form-error" role="alert">{error}</p> : null}</PageFrame>;
}
