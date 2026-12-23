import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";

interface Props { disabled?: boolean; compact?: boolean; onFile: (file: File) => void; }
const extensions: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg" };
const maximumMs = 60_000;
const options = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg"];

export function VoiceRecorder({ disabled, compact = false, onFile }: Props) {
  const recorder = useRef<MediaRecorder>();
  const stream = useRef<MediaStream>();
  const operation = useRef<symbol>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const latest = useRef({ onFile, disabled });
  latest.current = { onFile, disabled };
  const [pending, setPending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");

  const release = () => {
    clearTimeout(timer.current);
    operation.current = undefined;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = undefined;
    const active = recorder.current;
    recorder.current = undefined;
    if (active) {
      active.onstop = null; active.ondataavailable = null; active.onerror = null;
      if (active.state !== "inactive") active.stop();
    }
  };
  useEffect(() => release, []);

  const start = async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("当前环境无法录音，请使用 HTTPS 或本机浏览器，或直接上传音频。"); return;
    }
    if (operation.current || latest.current.disabled) return;
    const token = Symbol("recording");
    operation.current = token;
    setPending(true);
    try {
      const current = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (operation.current !== token) { current.getTracks().forEach((track) => track.stop()); return; }
      stream.current = current;
      if (latest.current.disabled) { release(); setPending(false); return; }
      const type = options.find((value) => MediaRecorder.isTypeSupported(value)) ?? "";
      const next = new MediaRecorder(current, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      next.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      next.onerror = () => {
        if (operation.current !== token) return;
        release(); setRecording(false); setPending(false); setError("录音失败，请重试");
      };
      next.onstop = () => {
        if (operation.current !== token) return;
        const mime = (next.mimeType || chunks[0]?.type || type).split(";")[0];
        release(); setRecording(false); setPending(false);
        if (!chunks.length || !extensions[mime]) { setError("未录到有效音频，或浏览器录音格式不受支持"); return; }
        if (latest.current.disabled) { setError("现在不能添加录音，请稍后重试"); return; }
        latest.current.onFile(new File(chunks, `录音-${Date.now()}.${extensions[mime]}`, { type: mime }));
      };
      next.start(); recorder.current = next; setRecording(true); setPending(false);
      timer.current = setTimeout(() => { if (next.state === "recording") next.stop(); }, maximumMs);
    } catch (err) {
      if (operation.current !== token) return;
      release(); setPending(false); setRecording(false);
      setError(err instanceof DOMException && err.name === "NotAllowedError" ? "麦克风权限被拒绝" : "无法使用麦克风");
    }
  };
  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  return (
    <div className="voice-recorder" data-recording={recording ? "true" : "false"}>
      {!compact ? <div className="voice-recorder__header">
        <span className="voice-recorder__title">
          <Mic size={15} aria-hidden="true" />
          语音录制
        </span>
      </div> : null}
      <div className="voice-recorder__controls">
        <button type="button" className={`secondary-button voice-recorder__btn${recording ? " is-recording" : ""}`} disabled={disabled || pending || recording}
          onClick={() => void start()}>
          <Mic size={17} aria-hidden="true" />
          <span>{recording ? "录音中（最多 60 秒）" : pending ? "等待设备授权" : "开始录音"}</span>
        </button>
        {recording ? (
          <button type="button" className="secondary-button voice-recorder__stop" onClick={stop}>
            <Square size={17} aria-hidden="true" />
            <span>停止并添加</span>
          </button>
        ) : null}
        {recording || pending ? (
          <button type="button" className="secondary-button voice-recorder__cancel" onClick={() => {
            release(); setRecording(false); setPending(false);
          }}>
            <X size={17} aria-hidden="true" />
            <span>取消录音</span>
          </button>
        ) : null}
      </div>
      {error ? <p className="form-error" role="alert">{error}</p> : null}
    </div>
  );
}
