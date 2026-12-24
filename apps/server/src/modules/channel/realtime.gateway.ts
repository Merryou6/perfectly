import { PresenceService } from "../hooks/presence.service";
import { HttpException, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { Duplex } from "node:stream";
import type { VoiceRoster, VoiceSpeakingEvent } from "@perfectly/contracts";
import WebSocket, { WebSocketServer } from "ws";
import type { AuthUser } from "../auth/current-user.decorator";
import { ChannelService } from "./channel.service";

type Key = { communityId: number; id: number };
type Peer = { id: string; socket: WebSocket; user: AuthUser; key: Key; kind: string; canWrite: boolean; mic: boolean; voice: boolean; speaking?: boolean; iceExpiresAt?: number; queue: Promise<void>; waiting: number; burst: number; burstAt: number; lastMessage: number; alive: boolean };

@Injectable()
export class RealtimeGateway implements OnModuleDestroy {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  private readonly rooms = new Map<number, Map<string, Peer>>();
  private readonly voiceRemovals = new Map<string, number>();
  private readonly logger = new Logger(RealtimeGateway.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly channels: ChannelService, private readonly subscriptions: PresenceService) {}

  attach(server: Server, origins: string[]) {
    server.on("upgrade", (request, socket: Duplex, head) => {
      socket.on("error", () => socket.destroy());
      let url: URL;
      try {
        url = new URL(request.url ?? "/", "http://localhost");
      } catch {
        socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
        return;
      }
      const presence = /^\/ws\/communities\/(\d+)\/presence$/.exec(url.pathname);
      if (presence && (!request.headers.origin || origins.includes(request.headers.origin))) {
        void this.subscriptions.upgrade(request, socket, head, url.searchParams.get("ticket") ?? "", Number(presence[1]))
          .catch(() => socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"));
        return;
      }
      const match = /^\/ws\/communities\/(\d+)\/channels\/(\d+)$/.exec(url.pathname);
      if (!match || (request.headers.origin && !origins.includes(request.headers.origin))) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
      const key = { communityId: Number(match[1]), id: Number(match[2]) };
      const token = url.searchParams.get("ticket");
      if (!token || token.length > 2048) {
        socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
        return;
      }
      void this.channels.authenticate(token, key).then(async (user) => {
        const channel = await this.channels.access(user, key);
        const limit = channel.kind === "TEXT" ? 100 : 12;
        if ((this.rooms.get(key.id)?.size ?? 0) >= limit) {
          socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n");
          return;
        }
        if (!socket.destroyed) this.server.handleUpgrade(request, socket, head, (ws) => this.connect(ws, user, key, channel.kind, !channel.muted && channel.community.status === "NORMAL"));
      }).catch(() => socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"));
    });
    this.channels.events.on("message", (key: Key, event: unknown) => {
      void this.broadcast(key.id, event).catch((error) => this.logger.error(error));
    });
    this.timer = setInterval(() => void this.heartbeat().catch((error) => this.logger.error(error)), 5000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    for (const socket of this.server.clients) socket.terminate();
    this.server.close();
  }

  async voiceRoster(user: AuthUser, communityId: number): Promise<VoiceRoster> {
    const channels = await this.channels.list(user, communityId, false);
    const channelIds = channels.filter(({ kind }) => kind === "VOICE").map(({ id }) => id);
    const online = (channelId: number) => [...this.rooms.get(channelId)?.values() ?? []]
      .filter((peer) => peer.voice && peer.socket.readyState === WebSocket.OPEN);
    const userIds = [...new Set(channelIds.flatMap((id) => online(id).map((peer) => peer.user.sub)))];
    if (!userIds.length) return {};
    const users = new Map((await this.channels.voiceUsers(userIds)).map((account) => [account.id, account]));
    const roster: VoiceRoster = {};
    for (const id of channelIds) {
      const members = new Map<number, boolean>();
      for (const { user: account, mic } of online(id)) {
        members.set(account.sub, Boolean(members.get(account.sub) || mic));
      }
      const rows = [...members].flatMap(([userId, mic]) => {
        const account = users.get(userId);
        return account ? [{ user: account, muted: !mic }] : [];
      });
      if (rows.length) roster[id] = rows;
    }
    return roster;
  }

  private connect(socket: WebSocket, user: AuthUser, key: Key, kind: string, canWrite: boolean) {
    const peer: Peer = { id: randomUUID(), socket, user, key, kind, canWrite, mic: false, voice: false, queue: Promise.resolve(), waiting: 0, burst: 0, burstAt: Date.now(), lastMessage: 0, alive: true };
    const room = this.rooms.get(key.id) ?? new Map<string, Peer>();
    this.rooms.set(key.id, room);
    room.set(peer.id, peer);
    this.send(peer, { type: "ready", peerId: peer.id, userId: user.sub, kind, canWrite, peers: [...room.values()].filter((other) => other !== peer).map((other) => this.presence(other)) });
    void this.broadcast(key.id, { type: "peer.joined", peer: this.presence(peer) }, peer.id);
    socket.on("pong", () => { peer.alive = true; });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      room.delete(peer.id);
      if (!room.size) this.rooms.delete(key.id);
      else void this.broadcast(key.id, { type: "peer.left", peerId: peer.id });
    });
    socket.on("message", (value, isBinary) => {
      const now = Date.now();
      if (now - peer.burstAt >= 1000) { peer.burst = 0; peer.burstAt = now; }
      // ICE candidates arrive in short bursts. Preserve signal order without allowing an unbounded queue.
      if (isBinary || ++peer.burst > 200 || peer.waiting >= 100) {
        socket.close(4408, "Too many messages");
        return;
      }
      const raw = value.toString();
      peer.waiting++;
      peer.queue = peer.queue.then(async () => {
        if (socket.readyState === WebSocket.OPEN) await this.receive(peer, raw);
      }).catch((error) => {
        this.send(peer, { type: "error", message: error instanceof HttpException ? error.message : "无法处理请求" });
      }).finally(() => { peer.waiting--; });
    });
  }

  private async receive(peer: Peer, raw: string) {
    const current = await this.refresh(peer);
    if (!current) return;
    const data = JSON.parse(raw) as { type?: string; body?: unknown; fileIds?: unknown; enabled?: boolean; to?: string; signal?: unknown } | null;
    if (data?.type === "message.send") {
      if (Date.now() - peer.lastMessage < 400) {
        this.send(peer, { type: "error", message: "消息发送过于频繁" });
        return;
      }
      peer.lastMessage = Date.now();
      const message = await this.channels.send(peer.user, peer.key, { body: data.body, fileIds: data.fileIds });
      this.send(peer, { type: "message.ack", id: message.id, status: message.status });
      return;
    }
    if (current.kind !== "TEXT") {
      if (data?.type === "voice.remove" && typeof data.to === "string" && await this.channels.canManage(peer.user, peer.key.communityId)) {
        const target = this.rooms.get(peer.key.id)?.get(data.to);
        if (target?.voice && target.user.sub !== peer.user.sub) {
          const key = this.voiceAccountKey(target);
          this.voiceRemovals.set(key, Date.now() + 30 * 60_000);
          const removed = [...this.rooms.get(peer.key.id)?.values() ?? []].filter((item) => item.voice && this.voiceAccountKey(item) === key);
          for (const item of removed) {
            item.voice = false; item.mic = false; item.speaking = false; item.iceExpiresAt = undefined;
            this.send(item, { type: "voice.state", enabled: false, removed: true });
            await this.broadcast(item.key.id, { type: "peer.voice", peer: this.presence(item) }, item.id);
          }
          this.send(peer, { type: "voice.removed", peerId: target.id });
          return;
        }
      }
      if (data?.type === "voice" && typeof data.enabled === "boolean") {
        if (data.enabled && (this.voiceRemovals.get(this.voiceAccountKey(peer)) ?? 0) > Date.now()) {
          this.send(peer, { type: "voice.state", enabled: false, removed: true });
          return;
        }
        const ice = data.enabled ? this.channels.voiceIce(peer.user, peer.key) : undefined;
        peer.voice = data.enabled;
        peer.iceExpiresAt = ice?.expiresAt;
        if (!peer.voice) { peer.mic = false; peer.speaking = false; }
        const speakers = peer.voice ? [...this.rooms.get(peer.key.id)?.values() ?? []]
          .filter((other) => other !== peer && other.voice && other.speaking && other.socket.readyState === WebSocket.OPEN)
          .map((other) => ({ peerId: other.id, userId: other.user.sub })) : undefined;
        this.send(peer, { type: "voice.state", enabled: peer.voice, speakers, ...(ice ? { iceServers: ice.servers } : {}) });
        await this.broadcast(peer.key.id, { type: "peer.voice", peer: this.presence(peer) }, peer.id);
        return;
      }
      if (peer.voice && data?.type === "mic" && typeof data.enabled === "boolean"
          && (!data.enabled || (!current.muted && current.community.status === "NORMAL"))) {
        peer.mic = data.enabled;
        if (!peer.mic) peer.speaking = false;
        await this.broadcast(peer.key.id, { type: "peer.mic", peer: this.presence(peer) });
        return;
      }
      if (peer.voice && data?.type === "speaking" && typeof data.enabled === "boolean") {
        if (!peer.mic || Boolean(peer.speaking) === data.enabled) return;
        peer.speaking = data.enabled;
        const event: VoiceSpeakingEvent = { type: "peer.speaking", peerId: peer.id, userId: peer.user.sub, enabled: data.enabled };
        await Promise.all([...this.rooms.get(peer.key.id)?.values() ?? []].map(async (other) => {
          if (other !== peer && other.voice && await this.refresh(other) && other.voice &&
            peer.voice && peer.mic && peer.speaking === event.enabled && peer.socket.readyState === WebSocket.OPEN) this.send(other, event);
        }));
        return;
      }
      if (peer.voice && data?.type === "signal" && typeof data.to === "string" && data.signal && typeof data.signal === "object") {
        const signal = this.voiceSignal(data.signal);
        if (!signal) { this.send(peer, { type: "error", message: "无效的语音信令" }); return; }
        const to = this.rooms.get(peer.key.id)?.get(data.to);
        if (to?.voice && to !== peer && await this.refresh(to) && to.socket.readyState === WebSocket.OPEN) {
          this.send(to, { type: "signal", from: peer.id, signal });
          return;
        }
      }
    }
    this.send(peer, { type: "error", message: "该频道不支持此操作或目标已离开" });
  }

  private voiceSignal(signal: object) {
    const data = signal as { description?: { type?: string; sdp?: string }; candidate?: { candidate?: string; sdpMid?: string; sdpMLineIndex?: number; usernameFragment?: string } };
    const offer = data.description;
    if (offer && (offer.type === "offer" || offer.type === "answer") && typeof offer.sdp === "string" && offer.sdp.length <= 16_384) {
      const media = offer.sdp.split(/\r?\n/).filter((line) => line.startsWith("m="));
      if (media.length === 1 && media[0].startsWith("m=audio ")) return { description: { type: offer.type, sdp: offer.sdp } };
    }
    const ice = data.candidate;
    if (ice && typeof ice.candidate === "string" && ice.candidate.length <= 2048) return {
      candidate: { candidate: ice.candidate,
        ...(typeof ice.sdpMid === "string" && ice.sdpMid.length <= 64 ? { sdpMid: ice.sdpMid } : {}),
        ...(ice.sdpMLineIndex === 0 ? { sdpMLineIndex: ice.sdpMLineIndex } : {}),
        ...(typeof ice.usernameFragment === "string" && ice.usernameFragment.length <= 256 ? { usernameFragment: ice.usernameFragment } : {}),
      },
    };
    return null;
  }

  private async broadcast(id: number, message: unknown, except?: string) {
    await Promise.all([...this.rooms.get(id)?.values() ?? []].map(async (peer) => {
      if (peer.id !== except && await this.refresh(peer)) this.send(peer, message);
    }));
  }

  private voiceAccountKey(peer: Peer) {
    return `${peer.key.id}:${peer.user.sub}`;
  }

  private async heartbeat() {
    for (const [key, expiresAt] of this.voiceRemovals) if (expiresAt <= Date.now()) this.voiceRemovals.delete(key);
    await Promise.all([...this.rooms.values()].flatMap((room) => [...room.values()]).map(async (peer) => {
      if (!peer.alive) { peer.socket.terminate(); return; }
      if (await this.refresh(peer)) {
        if (peer.voice && peer.iceExpiresAt && peer.iceExpiresAt - Date.now() <= 25_000) {
          const ice = this.channels.voiceIce(peer.user, peer.key);
          peer.iceExpiresAt = ice.expiresAt;
          this.send(peer, { type: "voice.ice", iceServers: ice.servers });
        }
        peer.alive = false;
        if (peer.socket.readyState === WebSocket.OPEN) peer.socket.ping();
      }
    }));
  }

  private async refresh(peer: Peer) {
    try {
      peer.user = await this.channels.sessionUser(peer.user);
      const channel = await this.channels.access(peer.user, peer.key);
      const canWrite = !channel.muted && channel.community.status === "NORMAL";
      if (channel.kind !== peer.kind || (peer.mic && !canWrite)) {
        peer.socket.close(4403, "Voice permission changed");
        return null;
      }
      if (peer.canWrite !== canWrite) {
        peer.canWrite = canWrite;
        this.send(peer, { type: "permissions", canWrite });
      }
      return channel;
    } catch {
      peer.socket.close(4403, "Channel permission revoked");
      return null;
    }
  }

  private presence(peer: Peer) {
    return { peerId: peer.id, userId: peer.user.sub, username: peer.user.username, mic: peer.mic, voice: peer.voice };
  }

  private send(peer: Peer, data: unknown) {
    if (peer.socket.readyState !== WebSocket.OPEN) return;
    if (peer.socket.bufferedAmount > 512 * 1024) { peer.socket.terminate(); return; }
    peer.socket.send(JSON.stringify(data));
  }
}
