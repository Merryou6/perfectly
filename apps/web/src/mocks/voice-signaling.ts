import type { VoiceParticipant, VoiceRoster, VoiceRosterMember, VoiceSignal } from "@perfectly/contracts";

const voiceTopic = (channelId: number) => `perfectly-mock-voice:${channelId}`;

export function openVoiceSignaling(channelId: number, userId: number, receive: (message: VoiceSignal) => void) {
  const removalKey = `perfectly_mock_voice_removed:${channelId}:${userId}`;
  if (sessionStorage.getItem(removalKey)) throw new Error("你已被移出此语音频道");
  const channel = new BroadcastChannel(voiceTopic(channelId));
  channel.onmessage = (event: MessageEvent<VoiceSignal>) => receive(event.data);
  return {
    send: (message: VoiceSignal) => channel.postMessage(message),
    close: () => channel.close(),
    recordRemoval: () => sessionStorage.setItem(removalKey, "1"),
  };
}

export function watchVoiceRoster(channelIds: number[], signal: AbortSignal, onRoster: (roster: VoiceRoster) => void) {
  if (signal.aborted || typeof BroadcastChannel === "undefined") return;
  const rooms = new Map<number, Map<string, { participant: VoiceParticipant; seenAt: number }>>();
  const publish = () => {
    if (signal.aborted) return;
    const roster: VoiceRoster = {};
    for (const [channelId, peers] of rooms) {
      const members = new Map<number, VoiceRosterMember>();
      for (const { participant: { user, muted } } of peers.values()) {
        members.set(user.id, { user, muted: (members.get(user.id)?.muted ?? true) && muted });
      }
      if (members.size) roster[channelId] = [...members.values()];
    }
    onRoster(roster);
  };
  const listeners = channelIds.map((channelId) => {
    const listener = new BroadcastChannel(voiceTopic(channelId));
    const peers = new Map<string, { participant: VoiceParticipant; seenAt: number }>();
    rooms.set(channelId, peers);
    listener.onmessage = ({ data }: MessageEvent<VoiceSignal>) => {
      if (data?.type === "join" || data?.type === "presence") {
        const participant = data.participant;
        const previous = peers.get(participant.peerId)?.participant;
        peers.set(participant.peerId, { participant, seenAt: Date.now() });
        if (!previous || previous.muted !== participant.muted) publish();
      } else if (data?.type === "leave" && peers.delete(data.peerId)) publish();
    };
    return listener;
  });
  const expiry = setInterval(() => {
    const cutoff = Date.now() - 6000;
    let changed = false;
    for (const peers of rooms.values()) {
      for (const [id, { seenAt }] of peers) {
        if (seenAt < cutoff) { peers.delete(id); changed = true; }
      }
    }
    if (changed) publish();
  }, 1000);
  signal.addEventListener("abort", () => {
    clearInterval(expiry);
    for (const listener of listeners) listener.close();
  }, { once: true });
}

export function resetVoiceRemovals() {
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith("perfectly_mock_voice_removed:")) sessionStorage.removeItem(key);
  }
}
