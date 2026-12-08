import { useEffect, useRef, useState } from "react";

interface Props { disabled?: boolean; onFile: (file: File) => void; }

export function VoiceRecorder({ disabled, onFile }: Props) {
  const recorder = useRef<MediaRecorder>();
  const stream = useRef<MediaStream>();
  const chunks = useRef<Blob[]>([]);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => { recorder.current?.stop(); stream.current?.getTracks().forEach((track) => track.stop()); }, []);

  const start = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError("当前浏览器不支持录音"); return; }
    try {
      const current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((value) => MediaRecorder.isTypeSupported(value)) ?? "";
      const next = new MediaRecorder(current, type ? { mimeType: type } : undefined);
      chunks.current = [];
      next.ondataavailable = (event) => { if (event.data.size) chunks.current.push(event.data); };
      next.onstop = () => {
        const mime = next.mimeType || "audio/webm";
        onFile(new File(chunks.current, `录音-${Date.now()}.webm`, { type: mime }));
        current.getTracks().forEach((track) => track.stop());
        stream.current = undefined;
      };
      next.start(); recorder.current = next; stream.current = current; setRecording(true);
    } catch (err) { setError(err instanceof DOMException && err.name === "NotAllowedError" ? "麦克风权限被拒绝" : "无法使用麦克风"); }
  };
  const stop = () => { recorder.current?.stop(); recorder.current = undefined; setRecording(false); };
  return <div className="voice-recorder"><button type="button" className="secondary-button" disabled={disabled || recording} onClick={() => void start()}>{recording ? "录音中" : "开始录音"}</button>{recording ? <button type="button" className="secondary-button" onClick={stop}>停止并添加</button> : null}{error ? <p className="form-error" role="alert">{error}</p> : null}</div>;
}
