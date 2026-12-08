import { bytesToHex, randomBytes } from "@noble/hashes/utils.js";
import type { VoiceParticipant, VoiceSignal } from "@perfectly/contracts";
import { channelsApi } from "./channels";
import { ApiError } from "./transport";

export interface VoicePeer extends VoiceParticipant {
  stream?: MediaStream;
}

interface Peer {
  participant: VoiceParticipant;
  connection: RTCPeerConnection;
  stream?: MediaStream;
  seenAt: number;
  pending: Promise<void>;
  candidates: RTCIceCandidateInit[];
}

type Signaling = ReturnType<typeof import("../mocks/voice-signaling").openVoiceSignaling>;
const loadSignaling = __MOCK_MODE__ ? () => import("../mocks/voice-signaling") : undefined;

export async function joinVoice(channelId: number, deviceId: string, controller: AbortController, callbacks: {
  onPeers: (peers: VoicePeer[]) => void;
  onError: (message: string) => void;
  onPermission: (canRemove: boolean) => void;
}) {
  if (!loadSignaling) throw new Error("语音服务尚未接入");
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined" || typeof BroadcastChannel === "undefined") {
    throw new Error("当前环境无法使用麦克风或实时语音，请使用支持 WebRTC 的浏览器并通过 HTTPS 或 localhost 打开");
  }

  const { signal } = controller;
  const admission = await channelsApi.voice(channelId, signal);
  const { openVoiceSignaling } = await loadSignaling();
  signal.throwIfAborted();
  const participant: VoiceParticipant = { peerId: bytesToHex(randomBytes(16)), user: admission.user, muted: false };
  const peers = new Map<string, Peer>();
  const removedPeers = new Set<string>();
  let media: MediaStream | undefined;
  let signaling: Signaling | undefined;
  let joined = false;
  let heartbeat: ReturnType<typeof setTimeout> | undefined;

  function publish() {
    callbacks.onPeers([...peers.values()].map(({ participant: member, stream }) => ({ ...member, stream })));
  }

  function closePeer(id: string) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    peer.connection.close();
  }

  function close() {
    clearTimeout(heartbeat);
    if (joined) signaling?.send({ type: "leave", peerId: participant.peerId });
    signaling?.close();
    peers.forEach((_, id) => closePeer(id));
    media?.getTracks().forEach((track) => track.stop());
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

  async function sendDescription(peer: Peer, description: RTCSessionDescriptionInit) {
    await peer.connection.setLocalDescription(description);
    const local = peer.connection.localDescription;
    if (local?.type === "offer" || local?.type === "answer") {
      send({ type: "description", from: participant.peerId, to: peer.participant.peerId,
        description: { type: local.type, sdp: local.sdp } });
    }
  }

  function queue(peer: Peer, action: () => Promise<void>) {
    peer.pending = peer.pending.then(async () => {
      if (!signal.aborted && peers.get(peer.participant.peerId) === peer) await action();
    }).catch((error: unknown) => {
      if (peers.get(peer.participant.peerId) === peer) handleError(error);
    });
  }

  function upsert(member: VoiceParticipant) {
    const current = peers.get(member.peerId);
    if (current) {
      current.seenAt = Date.now();
      if (current.participant.muted !== member.muted) {
        current.participant = member;
        publish();
      }
      return;
    }
    if (!media) return;
    const connection = new RTCPeerConnection({ iceServers: [] });
    const peer: Peer = { participant: member, connection, seenAt: Date.now(), pending: Promise.resolve(), candidates: [] };
    peers.set(member.peerId, peer);
    for (const track of media.getAudioTracks()) connection.addTrack(track, media);
    connection.onicecandidate = ({ candidate }) => {
      if (candidate && peers.get(member.peerId) === peer) {
        send({ type: "ice", from: participant.peerId, to: member.peerId, candidate: candidate.toJSON() });
      }
    };
    connection.ontrack = ({ track, streams }) => {
      if (peers.get(member.peerId) !== peer) return;
      peer.stream = streams[0] ?? new MediaStream([track]);
      publish();
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed" && peers.get(member.peerId) === peer) {
        fail("语音音轨连接失败，请重新加入");
      }
    };
    publish();
    if (participant.peerId < member.peerId) queue(peer, async () => sendDescription(peer, await connection.createOffer()));
  }

  function receive(message: VoiceSignal) {
    if (!joined || signal.aborted || !message) return;
    if (message.type === "join" || message.type === "presence") {
      if (removedPeers.has(message.participant.peerId)) return;
      if (message.type === "join") send({ type: "presence", participant });
      upsert(message.participant);
      return;
    }
    if (message.type === "leave") {
      closePeer(message.peerId);
      publish();
      return;
    }
    if (!("to" in message) || message.to !== participant.peerId) return;
    if (message.type === "removed") {
      signaling?.recordRemoval();
      fail("你已被移出此语音频道");
      return;
    }
    const peer = peers.get(message.from);
    if (!peer) return;
    const connection = peer.connection;
    if (message.type === "description") queue(peer, async () => {
      await connection.setRemoteDescription(message.description);
      for (const candidate of peer.candidates.splice(0)) await connection.addIceCandidate(candidate);
      if (message.description.type === "offer") await sendDescription(peer, await connection.createAnswer());
    });
    else if (message.type === "ice") queue(peer, async () => {
      if (connection.remoteDescription) await connection.addIceCandidate(message.candidate);
      else peer.candidates.push(message.candidate);
    });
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
    const stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true });
    if (signal.aborted) {
      stream.getTracks().forEach((track) => track.stop());
      signal.throwIfAborted();
    }
    media = stream;
    const [track] = media.getAudioTracks();
    if (!track || track.readyState !== "live") throw new Error("麦克风未返回可用的音轨");
    track.onended = () => fail("麦克风已断开，请重新选择设备并加入");
    const currentAdmission = await channelsApi.voice(channelId, signal);
    signal.throwIfAborted();
    callbacks.onPermission(currentAdmission.canRemove);
    joined = true;
    send({ type: "join", participant });
    heartbeat = setTimeout(() => void checkAdmission(), 1500);
    return {
      setMuted(muted: boolean) {
        track.enabled = !muted;
        participant.muted = muted;
        send({ type: "presence", participant });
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
    const canceled = signal.aborted;
    if (!canceled) controller.abort();
    if (canceled) throw error;
    if (error instanceof DOMException) {
      throw new Error(error.name === "NotAllowedError" ? "麦克风权限被拒绝" : "无法使用所选麦克风，请检查设备");
    }
    throw error;
  }
}
