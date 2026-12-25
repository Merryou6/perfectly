export type Presence = { peerId: string; userId: number; username: string; mic: boolean; voice: boolean };
export type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

type Link = { pc: RTCPeerConnection; sender?: RTCRtpSender; queue: Promise<void>; candidates: RTCIceCandidateInit[] };

export function createVoiceMesh({
  id, iceServers, send, audio, connection, onError,
}: {
  id: string; iceServers: RTCIceServer[];
  send: (to: string, signal: Signal) => void;
  audio: (id: string, stream: MediaStream | null) => void;
  connection: (id: string, state: RTCPeerConnectionState | null) => void;
  onError: () => void;
}) {
  const links = new Map<string, Link>();
  let currentIceServers = iceServers;
  let track: MediaStreamTrack | null = null;
  function queue(peer: string, work: (link: Link) => Promise<void>) {
    const link = links.get(peer);
    if (!link) return;
    link.queue = link.queue.then(async () => {
      if (links.get(peer) === link) await work(link);
    }).catch(() => { if (links.get(peer) === link) onError(); });
  }
  function remove(peer: string) {
    const link = links.get(peer);
    if (!link) return;
    links.delete(peer);
    link.pc.close();
    audio(peer, null); connection(peer, null);
  }
  function add(peer: string) {
    if (peer === id || links.has(peer)) return;
    try {
      const pc = new RTCPeerConnection({ iceServers: currentIceServers });
      // Only the offerer creates a transceiver. An answerer's pre-created
      // transceiver is not reused for a remotely offered audio m-line.
      const sender = id < peer ? pc.addTransceiver("audio", { direction: "sendrecv" }).sender : undefined;
      links.set(peer, { pc, sender, queue: Promise.resolve(), candidates: [] });
      pc.onicecandidate = ({ candidate }) => { if (candidate && links.get(peer)?.pc === pc) send(peer, { candidate: candidate.toJSON() }); };
      pc.ontrack = ({ streams, track: inbound }) => { if (links.get(peer)?.pc === pc) audio(peer, streams[0] ?? new MediaStream([inbound])); };
      pc.onconnectionstatechange = () => { if (links.get(peer)?.pc === pc) connection(peer, pc.connectionState); };
      connection(peer, pc.connectionState);
      queue(peer, async () => {
        if (track && sender) await sender.replaceTrack(track);
        if (id < peer) {
          await pc.setLocalDescription(await pc.createOffer());
          if (pc.localDescription && links.get(peer)?.pc === pc) send(peer, { description: pc.localDescription.toJSON() });
        }
      });
    } catch { onError(); }
  }
  return {
    add, remove,
    updateIceServers(next: RTCIceServer[]) {
      currentIceServers = next;
      // Updating the configuration itself preserves active calls. New links
      // and any later ICE restart will use the refreshed authorization.
      for (const { pc } of links.values()) {
        try { pc.setConfiguration({ ...pc.getConfiguration(), iceServers: next }); } catch { /* new peer links still get the refreshed servers */ }
      }
    },
    receive(peer: string, { description, candidate }: Signal) {
      add(peer);
      queue(peer, async (link) => {
        const { pc, candidates } = link;
        if (description?.type === "offer" || description?.type === "answer") {
          await pc.setRemoteDescription(description);
          if (description.type === "offer") {
            const audio = pc.getTransceivers().find(({ receiver }) => receiver.track.kind === "audio");
            if (!audio) throw new Error("Expected an audio transceiver");
            audio.direction = "sendrecv";
            link.sender = audio.sender;
            if (track) await audio.sender.replaceTrack(track);
          }
          for (const candidate of candidates.splice(0)) await pc.addIceCandidate(candidate);
          if (description.type === "offer") {
            await pc.setLocalDescription(await pc.createAnswer());
            if (pc.localDescription && links.get(peer)?.pc === pc) send(peer, { description: pc.localDescription.toJSON() });
          }
        } else if (candidate) {
          if (pc.remoteDescription) await pc.addIceCandidate(candidate);
          else if (candidates.length < 100) candidates.push(candidate);
        }
      });
    },
    async setTrack(next: MediaStreamTrack | null) {
      track = next;
      await Promise.all([...links.values()].map(({ sender }) => sender?.replaceTrack(next)));
    },
    close() { for (const peer of links.keys()) remove(peer); track = null; },
  };
}
