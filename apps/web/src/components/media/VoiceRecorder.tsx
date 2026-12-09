import { useEffect, useRef, useState } from "react";

interface Props { disabled?: boolean; onFile: (file: File) => void; }

export function VoiceRecorder({ disabled, onFile }: Props) {
  const recorder = useRef<MediaRecorder>();
  const stream = useRef<MediaStream>();
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => {
    active.current = false;
    if (recorder.current) {
      recorder.current.onstop = null;
      if (recorder.current.state !== "inactive") recorder.current.stop();
    }
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const start = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError("当前浏览器不支持录音"); return; }
    if (active.current) return;
    active.current = true;
    setPending(true);
    try {
      const current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) { current.getTracks().forEach((track) => track.stop()); return; }
      stream.current = current;
      const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"].find((value) => MediaRecorder.isTypeSupported(value)) ?? "";
      const next = new MediaRecorder(current, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      next.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      next.onstop = () => {
        const mime = (next.mimeType || "audio/webm").split(";")[0];
        onFile(new File(chunks, `录音-${Date.now()}.${mime.split("/")[1]}`, { type: mime }));
        current.getTracks().forEach((track) => track.stop());
        stream.current = undefined;
        recorder.current = undefined;
        active.current = false;
        setRecording(false);
      };
      next.start(); recorder.current = next; setRecording(true);
    } catch (err) {
      if (active.current) setError(err instanceof DOMException && err.name === "NotAllowedError" ? "麦克风权限被拒绝" : "无法使用麦克风");
      stream.current?.getTracks().forEach((track) => track.stop());
      active.current = false;
    } finally { setPending(false); }
  };
  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  return <div className="voice-recorder"><button type="button" className="secondary-button" disabled={disabled || pending || recording} onClick={() => void start()}>{recording ? "录音中" : pending ? "等待设备授权" : "开始录音"}</button>{recording ? <button type="button" className="secondary-button" onClick={stop}>停止并添加</button> : null}{error ? <p className="form-error" role="alert">{error}</p> : null}</div>;
}
