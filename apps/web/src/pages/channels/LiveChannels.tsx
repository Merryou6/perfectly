import { useEffect, useRef, useState } from "react";
import type { ChannelType, ContentAttachment, PageResult, UserSummary } from "@perfectly/contracts";
import { AdminForm, AdminRead, useAdminRead } from "@/components/management/AdminUi";
import { request } from "@/services/request";
import { LiveAttachmentEditor, useLivePostMedia } from "@/components/media/LivePostMedia";
import { confirmAction } from "@/services/navigation";
import { ChannelAttachment, RoomAudio } from "./ChannelAudio";
import { createVoiceMesh, type Presence, type Signal } from "./voice-mesh";
import { fullDate } from "@/utils/date";

type LiveChannel = { id: number; name: string; description: string | null; kind: ChannelType; memberOnly: boolean; active: boolean };
type Message = { id: number; status: string; author: UserSummary; body: string; createdAt: string; attachments?: ContentAttachment[] };
type HistoryPage = PageResult<Message> & { nextBeforeId: number | null };
type ChannelEvent =
  | { type: "ready"; peerId: string; userId: number; canWrite: boolean; peers: Presence[] }
  | { type: "peer.joined" | "peer.voice" | "peer.mic"; peer: Presence }
  | { type: "voice.state"; enabled: boolean; removed?: boolean; iceServers?: RTCIceServer[] }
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

const labels: Record<ChannelType, string> = { TEXT: "文字", VOICE: "语音", MIXED: "混合" };
export function LiveChannels({ communityId }: { communityId: number }) {
  const [selectedId, setSelectedId] = useState<number>();
  const [editing, setEditing] = useState<LiveChannel | "NEW">();
  const scope = `/communities/${communityId}`;
  const list = useAdminRead(async (signal) => {
    const context = await request<{ items: LiveChannel[]; canManage: boolean }>({
      path: `${scope}/channel-directory`, auth: true, signal,
    });
    return context;
  }, [scope]);
  return <AdminRead result={list}>{({ items, canManage }) => {
    const channel = items.find(({ id }) => id === selectedId) ?? items[0];
    return <div className="channels-layout">
      <nav className="channel-list" aria-label="社区频道">
        {items.map((row) => <button type="button" className="secondary-button" key={row.id}
          aria-pressed={channel?.id === row.id} onClick={() => { setSelectedId(row.id); setEditing(undefined); }}>
          {row.name}{!row.active ? "（已关闭）" : ""}<small>{labels[row.kind]} · {row.memberOnly ? "社区成员" : "已登录用户"}</small>
        </button>)}
        {canManage ? <button type="button" className="secondary-button" onClick={() => setEditing("NEW")}>新建频道</button> : null}
      </nav>
      <div>
        {channel && canManage ? <button type="button" className="secondary-button" onClick={() => setEditing(channel)}>编辑频道</button> : null}
        {editing ? <LiveChannelForm key={editing === "NEW" ? "new" : editing.id} channel={editing === "NEW" ? undefined : editing}
          cancel={() => setEditing(undefined)} save={async (value) => {
            const updating = editing !== "NEW";
            const row = await request<LiveChannel>({
              path: updating ? `${scope}/channels/${editing.id}` : `${scope}/channels`,
              method: updating ? "PATCH" : "POST", auth: true, data: value,
            });
            setSelectedId(row.id); setEditing(undefined); list.retry();
          }} /> : null}
        {channel?.active ? <LiveRoom communityId={communityId} channel={channel} key={channel.id} canManage={canManage} />
          : <p role="status">{channel ? "频道已关闭" : "当前没有可进入的频道"}</p>}
      </div>
    </div>;
  }}</AdminRead>;
}

function LiveChannelForm({ channel, save, cancel }: {
  channel?: LiveChannel; save: (value: Omit<LiveChannel, "id">) => Promise<void>; cancel: () => void;
}) {
  const [name, setName] = useState(channel?.name ?? "");
  const [description, setDescription] = useState(channel?.description ?? "");
  const [kind, setKind] = useState(channel?.kind ?? "TEXT");
  const [memberOnly, setMemberOnly] = useState(channel?.memberOnly ?? true);
  const [active, setActive] = useState(channel?.active ?? true);
  return <AdminForm label={channel ? "保存频道" : "创建频道"} save={async () => {
    if (channel?.active && !active && !await confirmAction({ title: "关闭频道", content: "关闭后将结束实时连接，保留历史消息。", confirmText: "关闭" })) return false;
    await save({ name: name.trim(), description, kind, memberOnly, active });
  }}>
    <label className="management-field">频道名称<input className="text-input" required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
    <label className="management-field">频道简介<textarea className="text-input" maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
    <label className="management-field">频道类型<select className="text-input" value={kind} disabled={Boolean(channel)}
      onChange={(e) => setKind(e.target.value as ChannelType)}>
      {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    <label><input type="checkbox" checked={memberOnly} onChange={(e) => setMemberOnly(e.target.checked)} />仅社区成员可进入</label>
    {channel ? <label><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />频道开放</label> : null}
    <button type="button" className="secondary-button" onClick={cancel}>取消</button>
  </AdminForm>;
}

type VoiceSession = { socket: WebSocket; id?: string; mesh?: ReturnType<typeof createVoiceMesh>; joined: boolean; stream?: MediaStream; request?: symbol };

function LiveRoom({ communityId, channel, canManage }: { communityId: number; channel: LiveChannel; canManage: boolean }) {
  const root = `/communities/${communityId}/channels/${channel.id}`;
  const [items, setItems] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [count, setCount] = useState(0);
  const [people, setPeople] = useState<Presence[]>([]);
  const [voice, setVoice] = useState<"OUT" | "CHANGING" | "IN">("OUT");
  const [mic, setMic] = useState<"OFF" | "ASKING" | "ON">("OFF");
  const [audio, setAudio] = useState<Record<string, MediaStream | null>>({});
  const [links, setLinks] = useState<Record<string, RTCPeerConnectionState | null>>({});
  const [canWrite, setCanWrite] = useState(false);
  const [userId, setUserId] = useState<number>();
  const [editId, setEditId] = useState<number>();
  const [removeId, setRemoveId] = useState<number>();
  const [reason, setReason] = useState("");
  const session = useRef<VoiceSession>();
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
  const stopMic = (current: VoiceSession) => {
    current.request = undefined;
    current.stream?.getTracks().forEach((track) => track.stop());
    current.stream = undefined;
    void current.mesh?.setTrack(null).catch(() => undefined);
    if (current.joined && current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "mic", enabled: false }));
    setMic("OFF");
  };
  function changeVoice() {
    const current = session.current;
    if (!current?.id || current.socket.readyState !== WebSocket.OPEN) return;
    if (!current.joined && typeof RTCPeerConnection === "undefined") { setError("当前浏览器不支持实时语音"); return; }
    setError("");
    if (current.joined) stopMic(current);
    setVoice("CHANGING");
    current.socket.send(JSON.stringify({ type: "voice", enabled: !current.joined }));
  }
  async function removeVoice(peer: Presence) {
    const current = session.current;
    if (!current || !await confirmAction({ title: "移出语音", content: `将 ${peer.username} 移出当前语音会话？其文字访问权限不受影响。`, confirmText: "移出" })) return;
    if (session.current === current && current.socket.readyState === WebSocket.OPEN) current.socket.send(JSON.stringify({ type: "voice.remove", to: peer.peerId }));
  }
  async function changeMic() {
    const current = session.current;
    if (!current?.joined || !current.mesh || !canWrite) return;
    if (current.stream || current.request) { stopMic(current); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setError("当前页面无法访问麦克风，请用 HTTPS 或 localhost 打开"); return; }
    const token = Symbol();
    current.request = token;
    setMic("ASKING"); setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (current.request !== token || session.current !== current || !current.joined || current.socket.readyState !== WebSocket.OPEN) {
        stream.getTracks().forEach((track) => track.stop()); return;
      }
      current.stream = stream;
      const [track] = stream.getAudioTracks();
      if (!track) throw new Error("没有可用的麦克风输入");
      track.addEventListener("ended", () => { if (current.stream === stream) stopMic(current); }, { once: true });
      await current.mesh.setTrack(track);
      if (current.request !== token) return;
      current.request = undefined;
      current.socket.send(JSON.stringify({ type: "mic", enabled: true }));
      setMic("ON");
    } catch {
      if (current.request !== token) return;
      stopMic(current);
      setError("无法打开麦克风，请检查浏览器权限或设备");
    }
  }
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
    setState("CONNECTING"); setError(""); setItems([]); setNext(undefined); peers.current.clear(); deleted.current.clear(); setPeople([]); setVoice("OUT"); setMic("OFF"); setAudio({}); setLinks({}); setCanWrite(false);
    const closed = (message: string) => {
      if (control.signal.aborted) return;
      initialHistory.abort(); older.current?.abort();
      clearTimeout(timer); setState("CLOSED"); setCount(0); setPeople([]); setCanWrite(false); setVoice("OUT"); setMic("OFF"); setError(message);
      const current = session.current;
      if (current && current.socket === socket) {
        current.request = undefined;
        current.stream?.getTracks().forEach((track) => track.stop());
        current.mesh?.close();
        session.current = undefined;
      }
    };
    void request<{ path: string; token: string }>({ path: `${root}/ticket`, method: "POST", auth: true, signal: control.signal })
      .then(({ path, token }) => {
        if (control.signal.aborted) return;
        socket = new WebSocket(socketUrl(path, token));
        const current: VoiceSession = { socket, joined: false };
        session.current = current;
        timer = setTimeout(() => { closed("频道连接超时"); socket?.close(); }, 10000);
        socket.onclose = ({ code }) => closed(code === 4403 ? "频道访问权限已变更，请重新进入" : "实时连接已断开，请重连");
        socket.onerror = () => closed("无法连接到频道");
        socket.onmessage = (event) => {
          if (control.signal.aborted || typeof event.data !== "string") return;
          let data: ChannelEvent;
          try { data = JSON.parse(event.data) as ChannelEvent; } catch { return; }
          if (data.type === "ready") {
            clearTimeout(timer); setState("READY");
            current.id = data.peerId; setCanWrite(data.canWrite); setUserId(data.userId);
            peers.current = new Map(data.peers.map((peer) => [peer.peerId, peer])); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]);
            if (channel.kind !== "VOICE") void history(initialHistory.signal).then((result) => {
              if (!initialHistory.signal.aborted) applyHistory(result);
            }, (err) => { if (!initialHistory.signal.aborted) setError(err.message); });
          } else if (data.type === "message" || data.type === "message.updated") {
            deleted.current.delete(data.message.id);
            merge([data.message]);
          } else if (data.type === "message.deleted") {
            deleted.current.add(data.messageId);
            setItems((current) => current.filter(({ id }) => id !== data.messageId));
          } else if (data.type === "peer.joined" || data.type === "peer.voice" || data.type === "peer.mic") {
            if (data.peer.peerId === current.id || (data.type === "peer.joined" && peers.current.has(data.peer.peerId))) return;
            peers.current.set(data.peer.peerId, data.peer); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]);
            if (current.joined && data.peer.peerId !== undefined && data.peer.userId !== undefined) {
              if (data.peer.voice) current.mesh?.add(data.peer.peerId);
              else current.mesh?.remove(data.peer.peerId);
            }
          } else if (data.type === "peer.left") {
            peers.current.delete(data.peerId); setCount(peers.current.size + 1);
            setPeople([...peers.current.values()]); current.mesh?.remove(data.peerId);
          } else if (data.type === "permissions") {
            setCanWrite(data.canWrite);
            if (!data.canWrite && (current.stream || current.request)) stopMic(current);
          } else if (data.type === "voice.state") {
            current.joined = data.enabled;
            setVoice(data.enabled ? "IN" : "OUT");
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
            } else {
              if (current.stream || current.request) stopMic(current);
              current.mesh?.close();
              current.mesh = undefined;
              if (data.removed) setError("你已被移出语音，本账号 30 分钟内不能重新加入");
            }
          } else if (data.type === "voice.ice" && current.joined) {
            current.mesh?.updateIceServers(data.iceServers);
          } else if (data.type === "signal" && current.joined) {
            current.mesh?.receive(data.from, data.signal);
          } else if (data.type === "error") setError(data.message);
        };
      }).catch((err) => closed(err instanceof Error ? err.message : "频道连接失败"));
    return () => {
      clearTimeout(timer); control.abort(); initialHistory.abort(); sending.current?.abort(); older.current?.abort();
      const current = session.current;
      if (current && current.socket === socket) {
        current.request = undefined;
        current.stream?.getTracks().forEach((track) => track.stop());
        current.mesh?.close();
        session.current = undefined;
      }
      socket?.close();
    };
  }, [root, channel.kind, attempt]);

  async function send() {
    if (sending.current || state !== "READY" || !canWrite || media.phase || (!draft.trim() && !media.files.length)) return;
    const control = new AbortController();
    sending.current = control; setPending(true); setNotice(""); setError("");
    try {
      const row = await request<Message>({
        path: editId ? `${root}/messages/${editId}` : `${root}/messages`, method: editId ? "PATCH" : "POST", auth: true,
        data: { body: draft.trim(), fileIds: media.files.map(({ id }) => id) }, signal: control.signal,
      });
      if (row.status === "PUBLISHED") merge([row]);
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
      if (!control.signal.aborted) applyHistory(result);
    } catch (err) {
      if (!control.signal.aborted) setError(err instanceof Error ? err.message : "无法读取历史消息");
    } finally {
      if (older.current === control) { older.current = undefined; setLoadingOlder(false); }
    }
  }

  return <section className="channel-room" aria-label={channel.name}>
    <header className="channel-room__header"><h2>{channel.name}</h2>
      <p role="status">{state === "READY" ? `实时连接 · 在线 ${count} 人` : state === "CONNECTING" ? "正在连接" : "未连接"}</p>
    </header>
    {channel.description ? <p>{channel.description}</p> : null}
    {channel.kind !== "TEXT" ? <section className="channel-live-voice" aria-label="实时语音">
      <h3>实时语音</h3>
      {typeof RTCPeerConnection === "undefined" ? <p>当前浏览器不支持实时语音</p> : <>
        <p>加入后可以收听，麦克风默认关闭。</p>
        <button type="button" className="secondary-button" disabled={state !== "READY" || voice === "CHANGING"} onClick={changeVoice}>
          {voice === "IN" ? "退出语音" : voice === "CHANGING" ? "请稍候…" : "加入语音"}
        </button>
        {voice === "IN" ? <>
          <button type="button" className="secondary-button" disabled={!canWrite && mic === "OFF"} onClick={() => void changeMic()}>
            {mic === "ON" ? "关闭麦克风" : mic === "ASKING" ? "取消打开麦克风" : "打开麦克风"}
          </button>
          {!canWrite ? <small>当前只能收听</small> : null}
          <ul aria-label="语音参与者"><li>你 · {mic === "ON" ? "麦克风开" : "麦克风关"}</li>
            {people.filter(({ voice: joined }) => joined).map((peer) => <li key={peer.peerId}>
              <span>{peer.username} · {peer.mic ? "麦克风开" : "麦克风关"}
                {links[peer.peerId] === "failed" ? " · 连线失败，可退出语音后重试" :
                  links[peer.peerId] === "connected" ? " · 已连接" : " · 连线中"}</span>
              {peer.mic && audio[peer.peerId] ? <RoomAudio name={peer.username} stream={audio[peer.peerId]!} /> : null}
              {canManage && peer.userId !== userId ? <button className="secondary-button" type="button"
                onClick={() => void removeVoice(peer)} aria-label={`移出 ${peer.username} 的语音`}>移出语音</button> : null}
            </li>)}
          </ul>
        </> : null}
      </>}
    </section> : null}
    {error ? <p role="alert" className="form-error">{error}</p> : null}
    {state === "CLOSED" ? <button type="button" className="secondary-button" disabled={pending || loadingOlder} onClick={() => setAttempt(attempt + 1)}>重连</button> : null}
    {channel.kind !== "VOICE" ? <>
      {next ? <button type="button" className="secondary-button" disabled={loadingOlder || state !== "READY"} onClick={() => void loadOlder()}>加载更早消息</button> : null}
      <div className="channel-messages" aria-label="频道消息">
        {items.map((row) => <article className={`channel-message${row.author.id === userId ? " channel-message--own" : ""}`} key={row.id}>
          <strong>{row.author.displayName}</strong> <time dateTime={row.createdAt}>{fullDate(row.createdAt)}</time>
          <p>{row.body}</p>
          {row.attachments?.map((file) => <ChannelAttachment key={`${file.id}:${file.url}`} path={root} file={file} />)}
          {row.author.id === userId && canWrite ? <button type="button" className="secondary-button" disabled={pending || Boolean(media.phase)} onClick={() => {
            setEditId(row.id); setDraft(row.body); media.clear(); media.setFiles(row.attachments ?? []);
          }}>编辑消息</button> : null}
          {canManage ? <button type="button" className="secondary-button" onClick={() => { setRemoveId(row.id); setReason(""); }}>移除消息</button> : null}
        </article>)}
      </div>
      {removeId ? <AdminForm label="确认移除" save={async () => {
        const body = reason.trim();
        if (!body) throw new Error("请填写移除原因");
        await request({ path: `${root}/messages/${removeId}/remove`, method: "POST", auth: true, data: { reason: body } });
        deleted.current.add(removeId); setItems((rows) => rows.filter(({ id }) => id !== removeId)); setRemoveId(undefined);
      }}>
        <label className="field-label">移除原因<input className="text-input" required maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        <button type="button" className="secondary-button" onClick={() => setRemoveId(undefined)}>取消</button>
      </AdminForm> : null}
      <form className="channel-compose" onSubmit={(event) => { event.preventDefault(); void send(); }}>
        {!canWrite && state === "READY" ? <p>当前只能读取消息</p> : null}
        <label className="field-label">{editId ? "编辑文字消息" : "文字消息"}
          <textarea className="text-area" maxLength={2000} value={draft} disabled={pending || !canWrite} onChange={(e) => setDraft(e.target.value)} />
        </label>
        <LiveAttachmentEditor media={media} disabled={pending || !canWrite} />
        <button type="submit" className="primary-button" disabled={pending || state !== "READY" || !canWrite || Boolean(media.phase) || (!draft.trim() && !media.files.length)}>
          {editId ? "保存消息" : "发送"}
        </button>
        {editId ? <button className="secondary-button" type="button" disabled={pending} onClick={() => { setEditId(undefined); setDraft(""); media.clear(); }}>取消编辑</button> : null}
        {notice ? <p role="status">{notice}</p> : null}
      </form>
    </> : null}
  </section>;
}
