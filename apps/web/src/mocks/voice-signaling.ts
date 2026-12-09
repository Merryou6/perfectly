import type { VoiceSignal } from "@perfectly/contracts";

export function openVoiceSignaling(channelId: number, userId: number, receive: (message: VoiceSignal) => void) {
  const removalKey = `perfectly_mock_voice_removed:${channelId}:${userId}`;
  if (sessionStorage.getItem(removalKey)) throw new Error("你已被移出此语音频道");
  const channel = new BroadcastChannel(`perfectly-mock-voice:${channelId}`);
  channel.onmessage = (event: MessageEvent<VoiceSignal>) => receive(event.data);
  return {
    send: (message: VoiceSignal) => channel.postMessage(message),
    close: () => channel.close(),
    recordRemoval: () => sessionStorage.setItem(removalKey, "1"),
  };
}

export function resetVoiceRemovals() {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith("perfectly_mock_voice_removed:")) sessionStorage.removeItem(key);
  }
}
