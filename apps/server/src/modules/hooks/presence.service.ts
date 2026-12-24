import { ForbiddenException, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import WebSocket, { WebSocketServer } from "ws";
import { PermissionService } from "../../common/permissions/permission.service";
import { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";

type Ticket = { id: number; actor: AuthUser; expires: number };
@Injectable()
export class PresenceService implements OnModuleDestroy {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: 128, perMessageDeflate: false });
  private readonly tickets = new Map<string, Ticket>();
  private readonly sockets = new Map<WebSocket, Ticket & { alive: boolean }>();
  private readonly offline = new Map<string, number>();
  private readonly timer = setInterval(() => this.reap(), 15000).unref();
  private readonly logger = new Logger(PresenceService.name);
  online: (id: number, actor: AuthUser) => Promise<string | null>;
  constructor(private readonly prisma: PrismaService, private readonly permissions: PermissionService) {}
  async ticket(actor: AuthUser, id: number) {
    await this.permissions.assertCanReadCommunity(actor, id);
    const ticket = randomUUID();
    const expires = Date.now() + 30000;
    this.tickets.set(ticket, { actor, id, expires });
    return { ticket, expiresAt: new Date(expires) };
  }
  private async check({ id, actor }: Ticket) {
    if (!await this.prisma.authSession.count({ where: { id: actor.sessionId, userId: actor.sub, revokedAt: null,
      expiresAt: { gt: new Date() }, user: { status: "ACTIVE" } } })) throw new ForbiddenException();
    await this.permissions.assertCanReadCommunity(actor, id);
  }
  async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, token: string, id: number) {
    const ticket = this.tickets.get(token);
    this.tickets.delete(token);
    if (!ticket || id !== ticket.id || ticket.expires <= Date.now()) throw new ForbiddenException();
    await this.check(ticket);
    if (socket.destroyed) return;
    this.server.handleUpgrade(request, socket, head, ws => {
      const key = id + ":" + ticket.actor.sub;
      const connected = () => [...this.sockets.values()].some(item => item.id === id && item.actor.sub === ticket.actor.sub);
      const first = !connected() && (this.offline.get(key) ?? 0) < Date.now();
      this.offline.delete(key);
      const entry = { ...ticket, alive: true };
      this.sockets.set(ws, entry);
      ws.on("error", () => ws.terminate());
      ws.on("pong", () => { entry.alive = true; });
      ws.once("close", () => {
        this.sockets.delete(ws);
        if (!connected()) this.offline.set(key, Date.now() + 300000);
      });
      if (first) void this.online(id, ticket.actor).catch(() => this.logger.warn("上线回调失败"));
    });
  }
  async deliver(communityId: number, text: string, sessionId?: string) {
    const payload = JSON.stringify({ type: sessionId ? "hook.alert" : "community.broadcast", id: randomUUID(), communityId, text });
    await Promise.all([...this.sockets].map(async ([socket, entry]) => {
      if (entry.id !== communityId || (sessionId && entry.actor.sessionId !== sessionId)) return;
      try {
        await this.check(entry);
        if (socket.readyState === WebSocket.OPEN) socket.send(payload);
      } catch { socket.terminate(); }
    }));
  }
  private reap() {
    for (const [key, ticket] of this.tickets) if (ticket.expires <= Date.now()) this.tickets.delete(key);
    for (const [key, time] of this.offline) if (time <= Date.now()) this.offline.delete(key);
    for (const [ws, entry] of this.sockets) {
      if (!entry.alive) { ws.terminate(); continue; }
      entry.alive = false;
      ws.ping();
      void this.check(entry).catch(() => ws.terminate());
    }
  }
  onModuleDestroy() {
    clearInterval(this.timer);
    for (const socket of this.sockets.keys()) socket.terminate();
    this.server.close();
  }
}
