import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX, X } from "lucide-react";
import { maxVoiceThreshold, minVoiceThreshold, type VoiceSettings } from "@/services/voice-settings";

export function VoiceSettingsDialog({ settings, change, close, error }: {
  error: string;
  settings: VoiceSettings; change: (changes: Partial<VoiceSettings>) => void; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let revision = 0;
    const refresh = async () => {
      const id = ++revision;
      const devices = await media.enumerateDevices().catch(() => []);
      if (id === revision) setInputs(devices.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default"));
    };
    void refresh();
    media.addEventListener("devicechange", refresh);
    return () => { revision++; media.removeEventListener("devicechange", refresh); };
  }, []);
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    element?.showModal();
    return () => { element?.close(); trigger?.focus(); };
  }, []);

  return <dialog className="channel-modal" ref={dialog} aria-labelledby="voice-settings-heading"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === dialog.current) close(); }}>
    <header className="channel-modal__header">
      <h2 id="voice-settings-heading">语音设置</h2>
      <button type="button" className="icon-button" aria-label="关闭语音设置" onClick={close}><X size={19} /></button>
    </header>
    <div className="channel-modal__fields voice-settings-fields">
      <label className="voice-device">麦克风输入
        <select aria-label="麦克风输入" value={settings.inputDevice ?? ""}
          onChange={event => change({ inputDevice: event.target.value || undefined })}>
          <option value="">系统默认麦克风</option>
          {settings.inputDevice && !inputs.some(d => d.deviceId === settings.inputDevice) &&
            <option value={settings.inputDevice} disabled>所选麦克风不可用</option>}
          {inputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
            {device.label || "麦克风 " + (index + 1)}
          </option>)}
        </select>
        {!inputs.length && !settings.inputDevice ? <small>授权麦克风后可选择可用设备</small> : null}
      </label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <VolumeSetting name="listening-volume" label="收听音量" muteLabel="收听静音" value={settings.listeningVolume}
        muted={settings.listeningMuted} icon={settings.listeningMuted ? VolumeX : Volume2}
        onVolume={(listeningVolume) => change({ listeningVolume })}
        onMute={() => change({ listeningMuted: !settings.listeningMuted })} />
      <VolumeSetting name="microphone-volume" label="麦克风音量" muteLabel="麦克风静音" value={settings.microphoneVolume}
        muted={settings.microphoneMuted} icon={settings.microphoneMuted ? MicOff : Mic}
        onVolume={(microphoneVolume) => change({ microphoneVolume })}
        onMute={() => change({ microphoneMuted: !settings.microphoneMuted })} />
      <div className="voice-setting">
        <label htmlFor="voice-threshold">自动开麦阈值</label>
        <span className="voice-setting__value" aria-hidden="true">{settings.thresholdDb} dBFS</span>
        <input id="voice-threshold" type="range" min={minVoiceThreshold} max={maxVoiceThreshold} step={1}
          aria-valuetext={`${settings.thresholdDb} dBFS`} aria-describedby="voice-threshold-help"
          value={settings.thresholdDb} onChange={(event) => change({ thresholdDb: event.currentTarget.valueAsNumber })} />
        <small id="voice-threshold-help">麦克风输入达到此阈值时才传送声音。数值越低，越容易触发。</small>
      </div>
    </div>
  </dialog>;
}

function VolumeSetting({ name, label, muteLabel, value, muted, icon: Icon, onVolume, onMute }: {
  name: string; label: string; muteLabel: string; value: number; muted: boolean; icon: typeof Mic;
  onVolume: (value: number) => void; onMute: () => void;
}) {
  return <div className="voice-setting">
    <label htmlFor={name}>{label}</label>
    <span className="voice-setting__value" aria-hidden="true">{value}%</span>
    <div className="voice-setting__slider">
      <input type="range" id={name} min={0} max={100} step={1} value={value}
        aria-valuetext={`${value}%`} onChange={(event) => onVolume(event.currentTarget.valueAsNumber)} />
      <button type="button" className="icon-button" aria-label={muteLabel} aria-pressed={muted}
        title={muted ? `取消${muteLabel}` : muteLabel} onClick={onMute}><Icon size={18} aria-hidden="true" /></button>
    </div>
  </div>;
}
