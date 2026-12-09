import { useEffect, useRef, useState } from "react";
import { joinVoice, type VoicePeer } from "@/services/voice";
import { confirmAction } from "@/services/navigation";

export function VoiceRoom({ channelId }: { channelId: number }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState("");
  const [phase, setPhase] = useState<"idle" | "joining" | "joined">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [canRemove, setCanRemove] = useState(false);
  const [removing, setRemoving] = useState<string>();
  const controller = useRef<AbortController>();
  const room = useRef<Awaited<ReturnType<typeof joinVoice>>>();

  useEffect(() => {
    let active = true;
    const refresh = () => void navigator.mediaDevices?.enumerateDevices()
      .then((list) => { if (active) setDevices(list.filter(({ kind }) => kind === "audioinput")); })
      .catch(() => {});
    refresh();
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () => {
      active = false;
      const pending = controller.current;
      controller.current = undefined;
      pending?.abort();
      navigator.mediaDevices?.removeEventListener("devicechange", refresh);
    };
  }, []);

  function leave() {
    const current = controller.current;
    controller.current = undefined;
    room.current = undefined;
    current?.abort();
    setPhase("idle");
    setPeers([]);
    setMuted(false);
    setRemoving(undefined);
  }

  async function join() {
    if (controller.current) return;
    const current = new AbortController();
    controller.current = current;
    setError("");
    setPhase("joining");
    try {
      const connection = await joinVoice(channelId, deviceId, current, {
        onPeers: setPeers,
        onPermission: setCanRemove,
        onError: (message) => {
          if (controller.current !== current) return;
          leave();
          setError(message);
        },
      });
      if (controller.current !== current) return;
      room.current = connection;
      setPhase("joined");
      void navigator.mediaDevices.enumerateDevices().then((list) => {
        if (controller.current === current) setDevices(list.filter(({ kind }) => kind === "audioinput"));
      }).catch(() => {});
    } catch (err) {
      if (controller.current !== current) return;
      leave();
      setError(err instanceof Error ? err.message : "无法加入语音");
    }
  }

  async function remove(peer: VoicePeer) {
    const current = room.current;
    if (!current || removing) return;
    setRemoving(peer.peerId);
    try {
      if (await confirmAction({ title: "移出语音", content: `将 ${peer.user.displayName} 移出语音频道？`, confirmText: "移出" })) {
        await current.remove(peer.peerId);
      }
    } catch (err) {
      if (room.current === current) setError(err instanceof Error ? err.message : "移出失败");
    } finally {
      if (room.current === current) setRemoving(undefined);
    }
  }

  return <section className="channel-voice" aria-label="语音交流">
    <h3>语音交流</h3>
    <label className="management-field">麦克风
      <select className="text-input" value={deviceId} disabled={phase !== "idle"} onChange={(event) => setDeviceId(event.target.value)}>
        <option value="">系统默认</option>
        {devices.filter(({ deviceId: id }) => id && id !== "default").map(({ deviceId: id, label }, index) =>
          <option key={id} value={id}>{label || `麦克风 ${index + 1}`}</option>)}
      </select>
    </label>
    <p role="status">{phase === "joining" ? "正在连接语音" : phase === "joined" ? "已加入语音" : "未加入语音"}</p>
    {error ? <p className="form-error" role="alert">{error}</p> : null}
    <div className="channel-voice__actions">
      {phase === "idle" ? <button type="button" className="primary-button" onClick={() => void join()}>加入语音</button>
        : <button type="button" className="secondary-button" onClick={leave}>{phase === "joining" ? "取消加入" : "退出语音"}</button>}
      {phase === "joined" ? <button type="button" className="secondary-button" onClick={() => {
        room.current?.setMuted(!muted);
        setMuted(!muted);
      }}>{muted ? "开启麦克风" : "关闭麦克风"}</button> : null}
    </div>
    {phase === "joined" ? <ul aria-label="语音成员">
      <li>你 · {muted ? "已静音" : "麦克风开启"}</li>
      {peers.map((peer) => <li key={peer.peerId}>
        <span>{peer.user.displayName} · {peer.muted ? "已静音" : peer.stream ? "麦克风开启" : "音轨连接中"}</span>
        {peer.stream ? <PeerAudio stream={peer.stream} /> : null}
        {canRemove ? <button type="button" className="text-button" disabled={Boolean(removing)}
          onClick={() => void remove(peer)}>移出 {peer.user.displayName}</button> : null}
      </li>)}
    </ul> : null}
  </section>;
}

function PeerAudio({ stream }: { stream: MediaStream }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);
  function play() {
    void audio.current?.play().then(() => setBlocked(false), () => setBlocked(true));
  }
  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    element.srcObject = stream;
    play();
    return () => { element.srcObject = null; };
  }, [stream]);
  return <>
    <audio ref={audio} autoPlay />
    {blocked ? <button type="button" className="text-button" onClick={play}>播放音频</button> : null}
  </>;
}
