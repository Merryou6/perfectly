import { HttpException, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer } from "ws";
import type { AuthUser } from "../auth/current-user.decorator";
import { ChannelService } from "./channel.service";

type Key = { communityId: number; id: number };
type Peer = { id: string; socket: WebSocket; user: AuthUser; key: Key; mic: boolean; busy: boolean; lastAt: number; alive: boolean };

@Injectable()
export class RealtimeGateway implements OnModuleDestroy {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });
  private readonly rooms = new Map<number, Map<string, Peer>>();
  private readonly logger = new Logger(RealtimeGateway.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly channels: ChannelService) {}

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
        if (!socket.destroyed) this.server.handleUpgrade(request, socket, head, (ws) => this.connect(ws, user, key, channel.kind));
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

  private connect(socket: WebSocket, user: AuthUser, key: Key, kind: string) {
    const peer: Peer = { id: randomUUID(), socket, user, key, mic: false, busy: false, lastAt: 0, alive: true };
    const room = this.rooms.get(key.id) ?? new Map<string, Peer>();
    this.rooms.set(key.id, room);
    room.set(peer.id, peer);
    this.send(peer, { type: "ready", peerId: peer.id, kind, peers: [...room.values()].filter((other) => other !== peer).map((other) => this.presence(other)) });
    void this.broadcast(key.id, { type: "peer.joined", peer: this.presence(peer) }, peer.id);
    socket.on("pong", () => { peer.alive = true; });
    socket.on("error", () => socket.terminate());
    socket.on("close", () => {
      room.delete(peer.id);
      if (!room.size) this.rooms.delete(key.id);
      else void this.broadcast(key.id, { type: "peer.left", peerId: peer.id });
    });
    socket.on("message", (value, isBinary) => {
      if (isBinary || peer.busy || Date.now() - peer.lastAt < 120) {
        this.send(peer, { type: "error", message: "请求过于频繁或格式不正确" });
        return;
      }
      peer.busy = true;
      peer.lastAt = Date.now();
      void this.receive(peer, value.toString()).catch((error) => {
        this.send(peer, { type: "error", message: error instanceof HttpException ? error.message : "无法处理请求" });
      }).finally(() => { peer.busy = false; });
    });
  }

  private async receive(peer: Peer, raw: string) {
    const current = await this.refresh(peer);
    if (!current) return;
    const data = JSON.parse(raw) as { type?: string; body?: unknown; fileIds?: unknown; enabled?: boolean; to?: string; signal?: unknown } | null;
    if (data?.type === "message.send") {
      const message = await this.channels.send(peer.user, peer.key, { body: data.body, fileIds: data.fileIds });
      this.send(peer, { type: "message.ack", id: message.id, status: message.status });
      return;
    }
    if (current.kind !== "TEXT" && !current.muted && current.community.status === "NORMAL") {
      if (data?.type === "mic" && typeof data.enabled === "boolean") {
        peer.mic = data.enabled;
        await this.broadcast(peer.key.id, { type: "peer.mic", peer: this.presence(peer) });
        return;
      }
      if (data?.type === "signal" && typeof data.to === "string" && data.signal && typeof data.signal === "object") {
        const to = this.rooms.get(peer.key.id)?.get(data.to);
        if (to && to !== peer && await this.refresh(to)) {
          this.send(to, { type: "signal", from: peer.id, signal: data.signal });
          return;
        }
      }
    }
    this.send(peer, { type: "error", message: "该频道不支持此操作或目标已离开" });
  }

  private async broadcast(id: number, message: unknown, except?: string) {
    await Promise.all([...this.rooms.get(id)?.values() ?? []].map(async (peer) => {
      if (peer.id !== except && await this.refresh(peer)) this.send(peer, message);
    }));
  }

  private async heartbeat() {
    await Promise.all([...this.rooms.values()].flatMap((room) => [...room.values()]).map(async (peer) => {
      if (!peer.alive) { peer.socket.terminate(); return; }
      if (await this.refresh(peer)) {
        peer.alive = false;
        if (peer.socket.readyState === WebSocket.OPEN) peer.socket.ping();
      }
    }));
  }

  private async refresh(peer: Peer) {
    try {
      peer.user = await this.channels.sessionUser(peer.user);
      const channel = await this.channels.access(peer.user, peer.key);
      if (peer.mic && (channel.muted || channel.kind === "TEXT" || channel.community.status !== "NORMAL")) {
        peer.socket.close(4403, "Voice permission changed");
        return null;
      }
      return channel;
    } catch {
      peer.socket.close(4403, "Channel permission revoked");
      return null;
    }
  }

  private presence(peer: Peer) {
    return { peerId: peer.id, userId: peer.user.sub, username: peer.user.username, mic: peer.mic };
  }

  private send(peer: Peer, data: unknown) {
    if (peer.socket.readyState !== WebSocket.OPEN) return;
    if (peer.socket.bufferedAmount > 512 * 1024) { peer.socket.terminate(); return; }
    peer.socket.send(JSON.stringify(data));
  }
}
