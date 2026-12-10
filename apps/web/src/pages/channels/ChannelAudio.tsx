import { useEffect, useRef, useState } from "react";
import type { ContentAttachment } from "@perfectly/contracts";
import { getSessionToken } from "@/services/session-storage";

export function RoomAudio({ name, stream }: { name: string; stream: MediaStream }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = audio.current;
    let alive = true;
    if (element) {
      element.srcObject = stream;
      void element.play().then(() => { if (alive) setBlocked(false); }, () => { if (alive) setBlocked(true); });
    }
    return () => { alive = false; if (element) element.srcObject = null; };
  }, [stream]);
  return <><audio ref={audio} autoPlay aria-label={`${name} 的语音`} />
    {blocked ? <button className="secondary-button" type="button" onClick={() => {
      void audio.current?.play().then(() => setBlocked(false), () => setBlocked(true));
    }}>播放 {name} 的语音</button> : null}</>;
}

export function ChannelAttachment({ path, file }: { path: string; file: ContentAttachment }) {
  const [src, setSrc] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const operation = useRef<AbortController>();
  const objectUrl = useRef("");
  useEffect(() => () => { operation.current?.abort(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); }, []);
  const load = async () => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setLoading(true); setError("");
    const token = getSessionToken();
    try {
      if (!token) throw new Error("请重新登录");
      const res = await fetch(`${__API_BASE__}${path}/files/${encodeURIComponent(file.id)}`, {
        headers: { Authorization: `Bearer ${token}` }, signal: controller.signal,
      });
      if (!res.ok) throw new Error("无法读取附件，文件可能已删除或权限已变化");
      const blob = await res.blob();
      if (getSessionToken() !== token || controller.signal.aborted) return;
      objectUrl.current = URL.createObjectURL(blob);
      setSrc(objectUrl.current);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "读取附件失败");
    } finally { operation.current = undefined; if (!controller.signal.aborted) setLoading(false); }
  };
  return <div className="channel-message__attachment">
    {file.available === false || !file.url ? <small>{file.name} · 暂不可查看</small> : src ? <>
      {file.kind === "IMAGE" ? <img src={src} alt={file.name} /> : file.kind === "VIDEO" ?
        <video src={src} controls playsInline aria-label={file.name} /> : file.kind === "AUDIO" ?
          <audio src={src} controls aria-label={file.name} /> : null}
      <a href={src} download={file.name}>下载 {file.name}</a>
    </> : <button className="secondary-button" type="button" disabled={loading} onClick={() => void load()}>{loading ? "读取中…" : `打开附件：${file.name}`}</button>}
    {error ? <p role="alert" className="form-error">{error}</p> : null}
  </div>;
}
