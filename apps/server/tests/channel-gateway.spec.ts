import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import type { AddressInfo } from "node:net";
import WebSocket from "ws";
import { RealtimeGateway } from "../src/modules/channel/realtime.gateway";
import type { ChannelService } from "../src/modules/channel/channel.service";
import type { AuthUser } from "../src/modules/auth/current-user.decorator";

test("authenticated room handles voice opt-in, ordered ICE, permissions, and channel boundaries", { timeout: 8000 }, async () => {
  const http = createServer();
  const clients: WebSocket[] = [];
  const muted = new Set<number>();
  const fake = {
    events: new EventEmitter(),
    async authenticate(token: string, { id }: { id: number }) {
      const [channel, raw, session = raw] = token.split("-");
      if (Number(channel) !== id) throw new Error("wrong room");
      return { sub: Number(raw), sessionId: session, username: `user${raw}` } as AuthUser;
    },
    async sessionUser(user: AuthUser) { return user; },
    voiceIce(user: AuthUser) {
      return { servers: [{ urls: "turn:127.0.0.1:3478", username: `relay-${user.sub}`, credential: "test-only" }] };
    },
    async canManage(user: AuthUser) { return user.sub === 1; },
    async access(user: AuthUser, { id }: { id: number }) {
      return { kind: id < 30 ? "MIXED" : "TEXT", muted: muted.has(user.sub), community: { status: "NORMAL" } };
    },
  };
  const gateway = new RealtimeGateway(fake as unknown as ChannelService);
  gateway.attach(http, ["http://127.0.0.1"]);
  http.listen(0, "127.0.0.1");
  await once(http, "listening");

  type Event = { type: string; peerId?: string; enabled?: boolean; removed?: boolean; canWrite?: boolean; iceServers?: { urls: string; username?: string }[]; signal?: { candidate: { candidate: string } } };
  const connect = (id: number, sub: number, ticket = `${id}-${sub}`) => {
    const socket = new WebSocket(`ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws/communities/1/channels/${id}?ticket=${ticket}`);
    clients.push(socket);
    const queued: Event[] = [];
    socket.on("message", (value) => queued.push(JSON.parse(value.toString()) as Event));
    return {
      socket,
      send: (value: unknown) => socket.send(JSON.stringify(value)),
      next: async (type: string) => {
        const expires = Date.now() + 3000;
        while (Date.now() < expires) {
          const index = queued.findIndex((item) => item.type === type);
          if (index >= 0) return queued.splice(index, 1)[0];
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        assert.fail(`No ${type}; saw ${queued.map((event) => event.type)}`);
      },
    };
  };

  try {
    const [alice, bob, stranger, text] = [connect(10, 1), connect(10, 2), connect(20, 3), connect(30, 4)];
    const [a, b, s] = await Promise.all([alice.next("ready"), bob.next("ready"), stranger.next("ready"), text.next("ready")]);
    const denied = connect(10, 1, "20-1");
    const [error] = await once(denied.socket, "error");
    assert.match((error as Error).message, /403/);
    assert.ok(a.peerId);
    assert.equal(a.iceServers, undefined);
    alice.send({ type: "mic", enabled: true });
    await alice.next("error");
    text.send({ type: "voice", enabled: true });
    await text.next("error");
    for (const client of [alice, bob, stranger]) {
      client.send({ type: "voice", enabled: true });
      const ack = await client.next("voice.state");
      assert.equal(ack.enabled, true);
      assert.equal(ack.iceServers?.[0]?.urls, "turn:127.0.0.1:3478");
    }
    alice.send({ type: "signal", to: s.peerId, signal: { candidate: { candidate: "candidate:wrong-room", sdpMid: "0" } } });
    await alice.next("error");
    alice.send({ type: "signal", to: b.peerId, signal: { description: { type: "offer", sdp: "m=video 9 UDP" } } });
    await alice.next("error");
    for (let index = 0; index < 20; index++) {
      alice.send({ type: "signal", to: b.peerId, signal: { candidate: { candidate: `candidate:${index}`, sdpMid: "0" } } });
    }
    for (let index = 0; index < 20; index++) {
      assert.equal((await bob.next("signal")).signal?.candidate.candidate, `candidate:${index}`);
    }
    muted.add(2);
    bob.send({ type: "mic", enabled: true });
    assert.equal((await bob.next("permissions")).canWrite, false);
    await bob.next("error");
    bob.send({ type: "voice.remove", to: a.peerId });
    await bob.next("error");
    const bobAlt = connect(10, 2, "10-2-second");
    await bobAlt.next("ready");
    bobAlt.send({ type: "voice", enabled: true });
    assert.equal((await bobAlt.next("voice.state")).enabled, true);
    alice.send({ type: "voice.remove", to: b.peerId });
    const removed = await bob.next("voice.state");
    assert.equal(removed.removed, true);
    assert.equal(removed.iceServers, undefined);
    assert.equal((await bobAlt.next("voice.state")).removed, true);
    assert.equal((await alice.next("voice.removed")).peerId, b.peerId);
    const bobNew = connect(10, 2, "10-2-third");
    await bobNew.next("ready");
    for (const session of [bob, bobNew]) {
      session.send({ type: "voice", enabled: true });
      assert.equal((await session.next("voice.state")).enabled, false);
    }
    const otherRoom = connect(20, 2, "20-2-third");
    await otherRoom.next("ready");
    otherRoom.send({ type: "voice", enabled: true });
    assert.equal((await otherRoom.next("voice.state")).enabled, true);
  } finally {
    for (const socket of clients) socket.terminate();
    gateway.onModuleDestroy();
    await new Promise<void>((resolve) => http.close(() => resolve()));
  }
});
