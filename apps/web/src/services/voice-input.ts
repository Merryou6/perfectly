import { voiceGateUrl } from "./voice-gate-url";
import type { VoiceSettings } from "./voice-settings";

export interface VoiceInput {
  track: MediaStreamTrack;
  update: (settings: VoiceSettings) => void;
}

export async function openVoiceInput(
  signal: AbortSignal,
  getSettings: () => VoiceSettings,
  onEnded: () => void,
  onSpeaking: (speaking: boolean) => void,
): Promise<VoiceInput> {
  signal.throwIfAborted();
  const context = new AudioContext();
  let capture: MediaStream | undefined;
  let output: MediaStreamTrack | undefined;
  let gate: AudioWorkletNode | undefined;
  function close() {
    signal.removeEventListener("abort", close);
    capture?.getTracks().forEach((track) => track.stop());
    output?.stop();
    gate?.port.close();
    if (context.state !== "closed") void context.close().catch(() => undefined);
  }
  signal.addEventListener("abort", close, { once: true });
  try {
    const { inputDevice } = getSettings();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: inputDevice ? { deviceId: { exact: inputDevice } } : true, video: false,
    });
    if (signal.aborted) {
      stream.getTracks().forEach((track) => track.stop());
      signal.throwIfAborted();
    }
    capture = stream;
    const [microphone] = stream.getAudioTracks();
    if (!microphone) throw new Error("没有可用的麦克风输入");
    await context.audioWorklet.addModule(voiceGateUrl.href);
    signal.throwIfAborted();
    gate = new AudioWorkletNode(context, "perfectly-voice-gate", {
      channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1],
    });
    gate.addEventListener("processorerror", onEnded, { once: true, signal });
    gate.port.onmessage = ({ data }) => {
      if (!signal.aborted && typeof data === "boolean") onSpeaking(data);
    };
    const gain = gate.parameters.get("gain")!;
    const threshold = gate.parameters.get("threshold")!;
    const update = (settings: VoiceSettings) => {
      gain.value = settings.microphoneVolume / 100;
      threshold.value = 10 ** (settings.thresholdDb / 20);
    };
    update(getSettings());
    const destination = context.createMediaStreamDestination();
    [output] = destination.stream.getAudioTracks();
    context.createMediaStreamSource(stream).connect(gate).connect(destination);
    await context.resume();
    signal.throwIfAborted();
    if (microphone.readyState !== "live") throw new Error("没有可用的麦克风输入");
    microphone.addEventListener("ended", onEnded, { once: true, signal });
    return { track: output, update };
  } catch (error) {
    close();
    throw error;
  }
}
