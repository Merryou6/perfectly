export interface VoiceSettings {
  inputDevice?: string;
  listeningVolume: number;
  listeningMuted: boolean;
  microphoneVolume: number;
  microphoneMuted: boolean;
  thresholdDb: number;
}

const storageKey = "perfectly:voice-settings";
export const minVoiceThreshold = -60;
export const maxVoiceThreshold = 0;
const defaults: VoiceSettings = {
  listeningVolume: 100,
  listeningMuted: false,
  microphoneVolume: 100,
  microphoneMuted: false,
  thresholdDb: -50,
};

function readNumber(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
}

export function readVoiceSettings(): VoiceSettings {
  try {
    const stored: Partial<VoiceSettings> | null = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (!stored || typeof stored !== "object") return defaults;
    return {
      listeningVolume: readNumber(stored.listeningVolume, defaults.listeningVolume, 0, 100),
      listeningMuted: stored.listeningMuted === true,
      microphoneVolume: readNumber(stored.microphoneVolume, defaults.microphoneVolume, 0, 100),
      microphoneMuted: stored.microphoneMuted === true,
      thresholdDb: readNumber(stored.thresholdDb, defaults.thresholdDb, minVoiceThreshold, maxVoiceThreshold),
    };
  } catch {
    return defaults;
  }
}

export function saveVoiceSettings(settings: VoiceSettings) {
  try { localStorage.setItem(storageKey, JSON.stringify({ ...settings, inputDevice: undefined })); } catch { /* settings still apply in this page */ }
}
