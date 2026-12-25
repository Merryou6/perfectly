import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { VoiceParticipant, VoiceSignal } from "@perfectly/contracts";
import { channelsApi } from "./channels";
import { ApiError } from "./transport";
import { openVoiceInput, type VoiceInput } from "./voice-input";
import { createVoiceMesh } from "./voice-mesh";
import type { VoiceSettings } from "./voice-settings";

export interface VoicePeer extends VoiceParticipant {
  stream?: MediaStream;
}

interface Peer {
  participant: VoiceParticipant;
  stream?: MediaStream;
  seenAt: number;
}

type Signaling = ReturnType<typeof import("../mocks/voice-signaling").openVoiceSignaling>;
const loadSignaling = __MOCK_MODE__ ? () => import("../mocks/voice-signaling") : undefined;

export async function joinVoice(channelId: number, controller: AbortController, callbacks: {
  onPeers: (peers: VoicePeer[]) => void;
  onError: (message: string) => void;
  onPermission: (canRemove: boolean) => void;
  getSettings: () => VoiceSettings;
  onMicrophone: (enabled: boolean) => void;
  onMicrophoneError: (message: string) => void;
  onSpeaking: (peerId: string, userId: number, speaking: boolean) => void;
}) {
  if (!loadSignaling) throw new Error("语音服务尚未接入");
  if (typeof RTCPeerConnection === "undefined" || typeof BroadcastChannel === "undefined") {
    throw new Error("当前浏览器不支持实时语音");
  }

  const { signal } = controller;
  const admission = await channelsApi.voice(channelId, signal);
  const { openVoiceSignaling } = await loadSignaling();
  signal.throwIfAborted();
  const participant: VoiceParticipant = { peerId: bytesToHex(randomBytes(16)), user: admission.user, muted: true };
  const peers = new Map<string, Peer>();
  const removedPeers = new Set<string>();
  let input: VoiceInput | undefined;
  let micRequest: AbortController | undefined;
  let inputDevice: string | undefined;
  let signaling: Signaling | undefined;
  let joined = false;
  let speaking = false;
  let heartbeat: ReturnType<typeof setTimeout> | undefined;
  const mesh = createVoiceMesh({
    id: participant.peerId,
    iceServers: [],
    send(to, { description, candidate }) {
      if (description?.type === "offer" || description?.type === "answer") {
        send({ type: "description", from: participant.peerId, to, description: { type: description.type, sdp: description.sdp } });
      } else if (candidate) send({ type: "ice", from: participant.peerId, to, candidate });
    },
    audio(id, stream) {
      const peer = peers.get(id);
      if (!peer) return;
      peer.stream = stream ?? undefined;
      publish();
    },
    connection(_id, state) {
      if (state === "failed") fail("语音音轨连接失败，请重新加入");
    },
    onError: () => fail("语音连接已中断，请重新加入"),
  });

  function publish() {
    callbacks.onPeers([...peers.values()].map(({ participant: member, stream }) => ({ ...member, stream })));
  }

  function closePeer(id: string) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    callbacks.onSpeaking(id, peer.participant.user.id, false);
    mesh.remove(id);
  }

  function close() {
    clearTimeout(heartbeat);
    if (joined) signaling?.send({ type: "leave", peerId: participant.peerId });
    signaling?.close();
    peers.clear();
    mesh.close();
    micRequest?.abort();
  }

  function fail(message: string) {
    if (signal.aborted) return;
    controller.abort();
    callbacks.onPeers([]);
    callbacks.onError(message);
  }

  function handleError(error: unknown) {
    fail(error instanceof ApiError && [401, 403, 404].includes(error.statusCode)
      ? error.message : "语音连接已中断，请重新加入");
  }

  function send(message: VoiceSignal) {
    if (!signal.aborted) signaling?.send(message);
  }

  function setMicrophoneStatus(enabled: boolean) {
    participant.muted = !enabled;
    callbacks.onMicrophone(enabled);
    if (joined) send({ type: "presence", participant });
  }

  function setSpeaking(enabled: boolean) {
    if (speaking === enabled) return;
    speaking = enabled;
    callbacks.onSpeaking(participant.peerId, participant.user.id, enabled);
    if (joined) send({ type: "speaking", peerId: participant.peerId, enabled });
  }

  function stopMicrophone() {
    micRequest?.abort();
    micRequest = undefined;
    input = undefined;
    void mesh.setTrack(null).catch((error) => { if (!signal.aborted) handleError(error); });
    setSpeaking(false);
    setMicrophoneStatus(false);
  }

  async function startMicrophone() {
    if (signal.aborted) return;
    const nextDevice = callbacks.getSettings().inputDevice;
    if (micRequest && nextDevice === inputDevice) return;
    if (micRequest) stopMicrophone();
    inputDevice = nextDevice;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("当前页面无法访问麦克风，请用 HTTPS 或 localhost 打开");
    const request = new AbortController();
    micRequest = request;
    let gateOpen = false;
    callbacks.onMicrophoneError("");
    try {
      const next = await openVoiceInput(request.signal, callbacks.getSettings, () => {
        stopMicrophone();
        callbacks.onMicrophoneError("麦克风已断开，请检查设备");
      }, (active) => {
        gateOpen = active;
        if (!participant.muted) setSpeaking(active);
      });
      if (request.signal.aborted) return;
      if (callbacks.getSettings().microphoneMuted) { stopMicrophone(); return; }
      input = next;
      await mesh.setTrack(input.track);
      if (!request.signal.aborted) {
        setMicrophoneStatus(true);
        setSpeaking(gateOpen);
      }
    } catch (error) {
      if (request.signal.aborted) return;
      stopMicrophone();
      throw error;
    }
  }

  function microphoneError(error: unknown) {
    if (error instanceof DOMException && error.name === "NotAllowedError") return "麦克风权限被拒绝";
    return "无法打开麦克风，请检查浏览器权限或设备";
  }

  function upsert(member: VoiceParticipant) {
    const current = peers.get(member.peerId);
    if (current) {
      current.seenAt = Date.now();
      if (current.participant.muted !== member.muted) {
        current.participant = member;
        if (member.muted) callbacks.onSpeaking(member.peerId, member.user.id, false);
        publish();
      }
      return;
    }
    const peer: Peer = { participant: member, seenAt: Date.now() };
    peers.set(member.peerId, peer);
    mesh.add(member.peerId);
    publish();
  }

  function receive(message: VoiceSignal) {
    if (!joined || signal.aborted || !message) return;
    if (message.type === "join" || message.type === "presence") {
      if (removedPeers.has(message.participant.peerId)) return;
      if (message.type === "join") {
        send({ type: "presence", participant });
        if (speaking) send({ type: "speaking", peerId: participant.peerId, enabled: true });
      }
      upsert(message.participant);
      return;
    }
    if (message.type === "leave") {
      closePeer(message.peerId);
      publish();
      return;
    }
    if (message.type === "speaking") {
      const member = peers.get(message.peerId)?.participant;
      if (member && !member.muted) callbacks.onSpeaking(member.peerId, member.user.id, message.enabled);
      return;
    }
    if (!("to" in message) || message.to !== participant.peerId) return;
    if (message.type === "removed") {
      signaling?.recordRemoval();
      fail("你已被移出此语音频道");
      return;
    }
    if (!peers.has(message.from)) return;
    if (message.type === "description") mesh.receive(message.from, { description: message.description });
    else if (message.type === "ice") mesh.receive(message.from, { candidate: message.candidate });
  }

  async function checkAdmission() {
    try {
      const current = await channelsApi.voice(channelId, signal);
      if (signal.aborted) return;
      callbacks.onPermission(current.canRemove);
      let changed = false;
      for (const [id, peer] of peers) {
        if (Date.now() - peer.seenAt > 6000) {
          closePeer(id);
          changed = true;
        }
      }
      if (changed) publish();
      send({ type: "presence", participant });
      heartbeat = setTimeout(() => void checkAdmission(), 1500);
    } catch (error) {
      handleError(error);
    }
  }

  try {
    signaling = openVoiceSignaling(channelId, admission.user.id, receive);
    signal.addEventListener("abort", close, { once: true });
    if (!callbacks.getSettings().microphoneMuted) {
      try { await startMicrophone(); } catch (error) { throw new Error(microphoneError(error)); }
    }
    const currentAdmission = await channelsApi.voice(channelId, signal);
    signal.throwIfAborted();
    callbacks.onPermission(currentAdmission.canRemove);
    joined = true;
    send({ type: "join", participant });
    if (speaking) send({ type: "speaking", peerId: participant.peerId, enabled: true });
    heartbeat = setTimeout(() => void checkAdmission(), 1500);
    return {
      setMuted(muted: boolean) {
        if (muted) {
          if (micRequest) stopMicrophone();
          callbacks.onMicrophoneError("");
        } else void startMicrophone().catch((error) => callbacks.onMicrophoneError(microphoneError(error)));
      },
      updateInput(settings: VoiceSettings) {
        input?.update(settings);
      },
      async remove(peerId: string) {
        const reply = await channelsApi.removeVoice(channelId, peerId, signal);
        signal.throwIfAborted();
        removedPeers.add(reply.peerId);
        send({ type: "removed", to: reply.peerId });
        closePeer(reply.peerId);
        publish();
      },
    };
  } catch (error) {
    if (!signal.aborted) controller.abort();
    throw error;
  }
}
