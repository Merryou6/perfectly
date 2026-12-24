import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import { useEffect, useRef, useState } from "react";
import type { ChannelSummary, ContentAttachment, PageResult, UserSummary, VoiceSpeaker, VoiceSpeakingEvent } from "@perfectly/contracts";
import { Avatar } from "@/components/Avatar";
import { AdminForm } from "@/components/management/AdminUi";
import { request } from "@/services/request";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import { confirmAction } from "@/services/navigation";
import { openVoiceInput, type VoiceInput } from "@/services/voice-input";
import { createVoiceMesh, type Presence, type Signal } from "@/services/voice-mesh";
import { useAuthStore } from "@/store/auth";
import { ChannelAttachment } from "./ChannelAttachment";
import { RoomAudio } from "./ChannelAudio";
import { useMessageScroll } from "./useMessageScroll";
import { ChannelComposer } from "./ChannelComposer";
import { ChannelMessageHeader } from "./ChannelMessageHeader";
import { VoiceMembers, type VoiceLifecycle } from "./VoiceMembers";

type Message = { id: number; status: string; author: UserSummary; body: string; createdAt: string; attachments?: ContentAttachment[] };
type HistoryPage = PageResult<Message> & { nextBeforeId: number | null };
type ChannelEvent =
  | { type: "ready"; peerId: string; userId: number; canWrite: boolean; peers: Presence[] }
  | { type: "peer.joined" | "peer.voice" | "peer.mic"; peer: Presence }
  | { type: "voice.state"; enabled: boolean; removed?: boolean; iceServers?: RTCIceServer[]; speakers?: VoiceSpeaker[] }
  | VoiceSpeakingEvent
  | { type: "voice.ice"; iceServers: RTCIceServer[] }
  | { type: "voice.removed"; peerId: string }
  | { type: "permissions"; canWrite: boolean }
  | { type: "signal"; from: string; signal: Signal }
  | { type: "peer.left"; peerId: string }
  | { type: "message" | "message.updated"; message: Message }
  | { type: "message.deleted"; messageId: number }
  | { type: "error"; message: string };

function socketUrl(route: string, token: string) {
  if (!/^\/ws\/communities\/\d+\/channels\/\d+$/.test(route)) throw new Error("频道连接地址不合法");
  const base = new URL(__API_BASE__, window.location.origin);
  const url = new URL(route, base.origin);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("ticket", token);
  return url;
}

type VoiceSession = {
  socket: WebSocket; id?: string; mesh?: ReturnType<typeof createVoiceMesh>; joined: boolean; canWrite: boolean;
  micRequest?: AbortController; input?: VoiceInput; inputDevice?: string;
  userId?: number;
  speakingEvents?: boolean;
};

export function LiveRoom({ communityId, channel, canManage, voiceLifecycle }: {
  communityId: number; channel: ChannelSummary; canManage: boolean; voiceLifecycle?: VoiceLifecycle;
}) {
  const root = `/communities/${communityId}/channels/${channel.id}`;
  const user = useAuthStore((auth) => auth.user);
  const [items, setItems] = useState<Message[]>([]);
  const scroll = useMessageScroll(items);
  const [draft, setDraft] = useState("");
  const [count, setCount] = useState(0);
  const [people, setPeople] = useState<Presence[]>([]);
  const [mic, setMic] = useState<"OFF" | "ASKING" | "ON">("OFF");
  const [audio, setAudio] = useState<Record<string, MediaStream | null>>({});
  const [links, setLinks] = useState<Record<string, RTCPeerConnectionState | null>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [userId, setUserId] = useState<number>();
  const [editId, setEditId] = useState<number>();
  const [removeId, setRemoveId] = useState<number>();
  const [reason, setReason] = useState("");
  const session = useRef<VoiceSession>();
  const settings = voiceLifecycle?.settings;
  const voiceSettings = useRef(settings);
  voiceSettings.current = settings;
  const media = useLivePostMedia(communityId, "CHANNEL");
  const [state, setState] = useState<"CONNECTING" | "READY" | "CLOSED">("CONNECTING");
  const [attempt, setAttempt] = useState(0);
  const [next, setNext] = useState<number>();
  const [pending, setPending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const sending = useRef<AbortController>();
  const older = useRef<AbortController>();
  const peers = useRef(new Map<string, Presence>());
  const deleted = useRef(new Set<number>());
  const messageUpdatesDuringSend = useRef(new Set<number>());
  const stopMic = (current: VoiceSession) => {
    current.micRequest?.abort();
    current.micRequest = undefined;
    current.input = undefined;
    void current.mesh?.setTrack(null).catch(() => undefined);
    if (current.joined && current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "mic", enabled: false }));
    if (current.id && current.userId !== undefined) voiceLifecycle?.onSpeaking(current.id, current.userId, false);
    setMic("OFF");
  };
  async function removeVoice(peer: Presence) {
    const current = session.current;
    if (!current || !await confirmAction({ title: "移出语音", content: `将 ${peer.username} 移出当前语音会话？`, confirmText: "移出" })) return;
    if (session.current === current && current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "voice.remove", to: peer.peerId }));
  }
  async function syncMic(current: VoiceSession) {
    if (!current.joined || !current.mesh || current.socket.readyState !== WebSocket.OPEN) return;
    if (!current.canWrite || voiceSettings.current?.microphoneMuted) {
      if (current.micRequest) stopMic(current);
      return;
    }
    const nextDevice = voiceSettings.current?.inputDevice;
    if (current.micRequest && nextDevice === current.inputDevice) return;
    if (current.micRequest) stopMic(current);
    current.inputDevice = nextDevice;
    if (!navigator.mediaDevices?.getUserMedia) { setError("当前页面无法访问麦克风，请用 HTTPS 或 localhost 打开"); return; }
    const request = new AbortController();
    current.micRequest = request;
    let ready = false;
    let speaking = false;
    const publishSpeaking = () => {
      if (!ready || request.signal.aborted || !current.joined || current.socket.readyState !== WebSocket.OPEN) return;
      if (current.id && current.userId !== undefined) voiceLifecycle?.onSpeaking(current.id, current.userId, speaking);
      if (current.speakingEvents) current.socket.send(JSON.stringify({ type: "speaking", enabled: speaking }));
    };
    setMic("ASKING"); setError("");
    try {
      const input = await openVoiceInput(request.signal, () => voiceSettings.current!, () => {
        stopMic(current);
        setError("麦克风已断开，请检查设备");
      }, (active) => { speaking = active; publishSpeaking(); });
      if (request.signal.aborted) return;
      current.input = input;
      await current.mesh.setTrack(input.track);
      if (request.signal.aborted) return;
      current.socket.send(JSON.stringify({ type: "mic", enabled: true }));
      ready = true;
      if (speaking) publishSpeaking();
      setMic("ON");
    } catch {
      if (request.signal.aborted) return;
      stopMic(current);
      setError("无法打开麦克风，请检查浏览器权限或设备");
    }
  }

  useEffect(() => {
    const current = session.current;
    if (current && settings) void syncMic(current);
  }, [settings?.microphoneMuted, settings?.inputDevice]);
  useEffect(() => { voiceLifecycle?.onInputError(error); }, [error]);
  useEffect(() => {
    if (settings) session.current?.input?.update(settings);
  }, [settings]);
  const merge = (messages: Message[], overwrite = true) => setItems((current) => {
    const saved = new Map(current.map((row) => [row.id, row]));
    for (const message of messages) if (message?.status === "PUBLISHED" && !deleted.current.has(message.id) && (overwrite || !saved.has(message.id))) saved.set(message.id, message);
    return [...saved.values()].sort((a, b) => a.id - b.id);
  });
  const history = (signal: AbortSignal, beforeId?: number) => request<HistoryPage>({
    path: `${root}/messages?pageSize=30${beforeId === undefined ? "" : `&beforeId=${beforeId}`}`, auth: true, signal,
  });
  const applyHistory = (result: HistoryPage) => {
    merge(result.items, false);
    // Advance using the server's raw page even when a live event removed an item.
    setNext(result.nextBeforeId ?? undefined);
  };

  useEffect(() => {
    const control = new AbortController();
    let socket: WebSocket | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const initialHistory = new AbortController();
    setState("CONNECTING"); setError(""); setItems([]); setNext(undefined); peers.current.clear(); deleted.current.clear(); setPeople([]); setMic("OFF"); setAudio({}); setLinks({}); setCanWrite(false);
    const closed = (message: string) => {
      if (control.signal.aborted) return;
      initialHistory.abort(); older.current?.abort();
      clearTimeout(timer); setState("CLOSED"); setCount(0); setPeople([]); setCanWrite(false); setMic("OFF"); setError(message);
      const current = session.current;
      if (current && current.socket === socket) {
        current.micRequest?.abort();
        current.mesh?.close();
        session.current = undefined;
      }
      voiceLifecycle?.onDisconnected(message);
    };
    if (voiceLifecycle && typeof RTCPeerConnection === "undefined") {
      closed("当前浏览器不支持实时语音");
      return;
    }
    void request<{ path: string; token: string }>({ path: `${root}/ticket`, method: "POST", auth: true, signal: control.signal })
      .then(({ path, token }) => {
        if (control.signal.aborted) return;
        socket = new WebSocket(socketUrl(path, token));
        const current: VoiceSession = { socket, joined: false, canWrite: false };
        session.current = current;
        timer = setTimeout(() => { closed("频道连接超时"); socket?.close(); }, 10000);
        socket.onclose = ({ code }) => {
          if (control.signal.aborted) return;
          if (code === 4403) { setItems([]); setNext(undefined); }
          closed(code === 4403 ? "频道访问权限已变更，请重新进入" : "实时连接已断开，请重连");
        };
        socket.onerror = () => closed("无法连接到频道");
        socket.onmessage = (event) => {
          if (control.signal.aborted || typeof event.data !== "string") return;
          let data: ChannelEvent;
          try { data = JSON.parse(event.data) as ChannelEvent; } catch { return; }
          if (data.type === "ready") {
            clearTimeout(timer); setState("READY");
            current.id = data.peerId; current.userId = data.userId; current.canWrite = data.canWrite; setCanWrite(data.canWrite); setUserId(data.userId);
            peers.current = new Map(data.peers.map((peer) => [peer.peerId, peer])); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]);
            if (voiceLifecycle) {
              timer = setTimeout(() => { closed("加入语音超时"); socket?.close(); }, 10000);
              current.socket.send(JSON.stringify({ type: "voice", enabled: true }));
            } else void history(initialHistory.signal).then((result) => {
              if (!initialHistory.signal.aborted) applyHistory(result);
            }, (err) => { if (!initialHistory.signal.aborted) setError(err.message); });
          } else if (data.type === "message" || data.type === "message.updated") {
            deleted.current.delete(data.message.id);
            if (sending.current) messageUpdatesDuringSend.current.add(data.message.id);
            merge([data.message]);
          } else if (data.type === "message.deleted") {
            deleted.current.add(data.messageId);
            setItems((current) => current.filter(({ id }) => id !== data.messageId));
          } else if (data.type === "peer.joined" || data.type === "peer.voice" || data.type === "peer.mic") {
            if (data.peer.peerId === current.id || (data.type === "peer.joined" && peers.current.has(data.peer.peerId))) return;
            peers.current.set(data.peer.peerId, data.peer); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]);
            if (!data.peer.voice || !data.peer.mic) voiceLifecycle?.onSpeaking(data.peer.peerId, data.peer.userId, false);
            if (current.joined && data.peer.peerId !== undefined && data.peer.userId !== undefined) {
              if (data.peer.voice) current.mesh?.add(data.peer.peerId);
              else current.mesh?.remove(data.peer.peerId);
            }
          } else if (data.type === "peer.left") {
            const departed = peers.current.get(data.peerId);
            if (departed) voiceLifecycle?.onSpeaking(data.peerId, departed.userId, false);
            peers.current.delete(data.peerId); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]); current.mesh?.remove(data.peerId);
          } else if (data.type === "peer.speaking" && current.joined) {
            voiceLifecycle?.onSpeaking(data.peerId, data.userId, data.enabled);
          } else if (data.type === "permissions") {
            const changed = current.canWrite !== data.canWrite;
            current.canWrite = data.canWrite;
            setCanWrite(data.canWrite);
            if (changed && voiceLifecycle) void syncMic(current);
          } else if (data.type === "voice.state") {
            clearTimeout(timer);
            const wasJoined = current.joined;
            current.joined = data.enabled;
            current.speakingEvents = Array.isArray(data.speakers);
            if (data.enabled) {
              if (current.mesh) current.mesh.updateIceServers(data.iceServers ?? []);
              else if (current.id && typeof RTCPeerConnection !== "undefined") {
                current.mesh = createVoiceMesh({
                  id: current.id, iceServers: data.iceServers ?? [],
                  send: (to, signal) => {
                    if (current.joined && current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "signal", to, signal }));
                  },
                  audio: (id, stream) => { if (!control.signal.aborted) setAudio((prev) => ({ ...prev, [id]: stream })); },
                  connection: (id, state) => { if (!control.signal.aborted) setLinks((prev) => ({ ...prev, [id]: state })); },
                  onError: () => { if (!control.signal.aborted) setError("部分语音连接失败，可以退出语音后重试"); },
                });
              }
              for (const peer of peers.current.values()) if (peer.voice) current.mesh?.add(peer.peerId);
              if (voiceLifecycle && !wasJoined) {
                voiceLifecycle.onJoined();
                for (const speaker of data.speakers ?? []) voiceLifecycle.onSpeaking(speaker.peerId, speaker.userId, true);
                void syncMic(current);
              }
            } else {
              closed(data.removed ? "你已被移出语音，本账号 30 分钟内不能重新加入" : "语音连接已结束");
              socket?.close();
            }
          } else if (data.type === "voice.ice" && current.joined) {
            current.mesh?.updateIceServers(data.iceServers);
          } else if (data.type === "signal" && current.joined) {
            current.mesh?.receive(data.from, data.signal);
          } else if (data.type === "error") {
            if (voiceLifecycle && !current.joined) { closed(data.message); socket?.close(); }
            else setError(data.message);
          }
        };
      }).catch((err) => closed(err instanceof Error ? err.message : "频道连接失败"));
    return () => {
      clearTimeout(timer); control.abort(); initialHistory.abort(); sending.current?.abort(); older.current?.abort();
      const current = session.current;
      if (current && current.socket === socket) {
        current.micRequest?.abort();
        current.mesh?.close();
        session.current = undefined;
      }
      socket?.close();
    };
  }, [root, channel.type, attempt]);

  const outgoing = useRef<{ signature: string; id: string }>();
  async function send() {
    if (sending.current || state !== "READY" || !canWrite || media.phase || (!draft.trim() && !media.files.length)) return;
    const control = new AbortController();
    messageUpdatesDuringSend.current.clear();
    sending.current = control; setPending(true); setNotice(""); setError("");
    try {
      const payload = { body: draft.trim(), fileIds: media.files.map(({ id }) => id) };
      const signature = JSON.stringify([root, payload]);
      if (outgoing.current?.signature !== signature) outgoing.current = { signature, id: bytesToHex(randomBytes(16)) };
      const row = await request<Message>({
        path: editId ? `${root}/messages/${editId}` : `${root}/messages`, method: editId ? "PATCH" : "POST", auth: true,
        data: editId ? payload : { ...payload, clientRequestId: outgoing.current.id }, signal: control.signal,
      });
      outgoing.current = undefined;
      if (!editId && row.status === "PUBLISHED") scroll.onSent();
      if (row.status === "PUBLISHED") merge([row], !messageUpdatesDuringSend.current.has(row.id));
      else setNotice(row.status === "PENDING" ? "消息已提交审核，暂未公开" : "消息未公开");
      if (row.status !== "PUBLISHED" && editId) setItems((current) => current.filter(({ id }) => id !== editId));
      setDraft(""); setEditId(undefined); media.clear();
    } catch (err) {
      if (!control.signal.aborted) setError(err instanceof Error ? err.message : "消息未发送");
    } finally {
      sending.current = undefined; setPending(false);
    }
  }

  async function loadOlder() {
    if (next === undefined || state !== "READY" || older.current) return;
    const control = new AbortController();
    older.current = control; setLoadingOlder(true);
    try {
      const result = await history(control.signal, next);
      if (!control.signal.aborted) { scroll.beforePrepend(); applyHistory(result); }
    } catch (err) {
      if (!control.signal.aborted) setError(err instanceof Error ? err.message : "无法读取历史消息");
    } finally {
      if (older.current === control) { older.current = undefined; setLoadingOlder(false); }
    }
  }

  if (voiceLifecycle) return <VoiceMembers members={[
    { id: "self", name: user?.displayName ?? "你", avatarUrl: user?.avatarUrl, avatarFileId: user?.avatarFileId,
      status: mic === "ON" ? "麦克风开" : mic === "ASKING" ? "正在打开麦克风" : "麦克风关" },
    ...people.filter((peer) => peer.voice).map((peer) => ({
      id: peer.peerId, name: peer.username,
      status: `${peer.mic ? "麦克风开" : "麦克风关"} · ${links[peer.peerId] === "connected" ? "已连接" :
        links[peer.peerId] === "failed" ? "连线失败，可退出语音后重试" : "连线中"}`,
      audio: peer.mic && audio[peer.peerId] ? <RoomAudio name={peer.username} stream={audio[peer.peerId]!}
        volume={voiceLifecycle.settings.listeningVolume} muted={voiceLifecycle.settings.listeningMuted} /> : null,
      action: canManage && peer.userId !== userId ? <button className="text-button" type="button"
        onClick={() => void removeVoice(peer)} aria-label={`移出 ${peer.username} 的语音`}>移出语音</button> : null,
    })),
  ]}>
    {!canWrite ? <small>当前只能收听</small> : null}
    {error ? <p role="alert" className="form-error">{error}</p> : null}
  </VoiceMembers>;

  return <section className="channel-room" aria-label={channel.name}>
    <header className="channel-room__status">
      <p role="status">{state === "READY" ? `实时连接 · 在线 ${count} 人` : state === "CONNECTING" ? "正在连接" : "未连接"}</p>
    </header>
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    {state === "CLOSED" ? <button type="button" className="secondary-button" disabled={pending || loadingOlder} onClick={() => setAttempt(attempt + 1)}>重连</button> : null}
    {channel.type !== "VOICE" ? <>
      {next ? <button type="button" className="secondary-button" disabled={loadingOlder || state !== "READY"} onClick={() => void loadOlder()}>加载更早消息</button> : null}
      <div ref={scroll.list} className="channel-messages" aria-label="频道消息"><div>
        {items.map((row) => <article className={`channel-message${row.author.id === userId ? " channel-message--own" : ""}`} key={row.id}>
          <Avatar size="small" name={row.author.displayName} src={row.author.avatarUrl} fileId={row.author.avatarFileId} />
          <div>
          <ChannelMessageHeader name={row.author.displayName} createdAt={row.createdAt}
            editDisabled={pending || Boolean(media.phase)}
            onEdit={row.author.id === userId && canWrite ? () => {
              setEditId(row.id); setDraft(row.body); media.clear(); media.setFiles(row.attachments ?? []);
            } : undefined}
            onRemove={canManage ? () => { setRemoveId(row.id); setReason(""); } : undefined} />
          <p>{row.body}</p>
          {row.attachments?.map((file) => <ChannelAttachment key={`${file.id}:${file.url}`} path={root} file={file} />)}
          </div>
        </article>)}
      </div></div>
      {removeId ? <AdminForm label="确认移除" save={async () => {
        const body = reason.trim();
        if (!body) throw new Error("请填写移除原因");
        await request({ path: `${root}/messages/${removeId}/remove`, method: "POST", auth: true, data: { reason: body } });
        deleted.current.add(removeId); setItems((rows) => rows.filter(({ id }) => id !== removeId)); setRemoveId(undefined);
      }}>
        <label className="field-label">移除原因<input className="text-input" required maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <button type="button" className="secondary-button" onClick={() => setRemoveId(undefined)}>取消</button>
      </AdminForm> : null}
      <ChannelComposer draft={draft} onDraft={setDraft} inputLabel={editId ? "编辑文字消息" : "文字消息"}
        placeholder={editId ? "编辑文字消息" : `发送消息到 #${channel.name}`} inputDisabled={pending || !canWrite}
        toolsDisabled={pending || !canWrite} attachmentCount={media.files.length}
        tools={<LiveAttachmentEditor media={media} disabled={pending || !canWrite} classified part="tools" />}
        attachments={media.files.length || media.phase || media.error ? <LiveAttachmentEditor media={media} disabled={pending || !canWrite} part="items" /> : undefined}
        sendDisabled={pending || state !== "READY" || !canWrite || Boolean(media.phase) || (!draft.trim() && !media.files.length)}
        sendLabel={editId ? "保存消息" : "发送"} submit={() => void send()}
        feedback={editId || notice || (!canWrite && state === "READY") ? <>
          {!canWrite && state === "READY" ? <p>当前只能读取消息</p> : null}
          {editId ? <button className="text-button" type="button" disabled={pending}
            onClick={() => { setEditId(undefined); setDraft(""); media.clear(); }}>取消编辑</button> : null}
          {notice ? <p role="status">{notice}</p> : null}
        </> : undefined} />
    </> : null}
  </section>;
}
