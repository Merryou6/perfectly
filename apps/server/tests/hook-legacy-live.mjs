import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import mariadb from "mariadb";
import { isDisposableAcceptanceDatabase } from "../dist/src/modules/health/health.controller.js";

const { NODE_ENV, PERFECTLY_DISPOSABLE_DB, DATABASE_URL, PERFECTLY_LIVE_DISPOSABLE } = process.env;
assert.equal(PERFECTLY_LIVE_DISPOSABLE, "yes");
assert(isDisposableAcceptanceDatabase(NODE_ENV, PERFECTLY_DISPOSABLE_DB, DATABASE_URL));
const db = await mariadb.createConnection(DATABASE_URL.replace(/^mysql:/, "mariadb:"));
const [operation, tag = randomBytes(5).toString("hex")] = process.argv.slice(2);
const name = "旧版回调验收" + tag;
const program = { when: [], actions: [{ type: "ANNOUNCE", text: name }] };
try {
  const [{ id, actorId }] = await db.query("SELECT id, owner_id AS actorId FROM community WHERE slug = 'city-walk'");
  const originalLog = { actorId, actions: ["ANNOUNCE"] };
  if (operation === "prepare") {
    const result = await db.query("INSERT INTO event_hook(community_id, name, event, program, enabled, version) VALUES (?, ?, 'USER_ONLINE', ?, 1, 7)",
      [id, name, JSON.stringify(program)]);
    await db.query("INSERT INTO event_hook_run(hook_id, hook_name, success, info) VALUES (?, ?, 1, ?)",
      [result.insertId, name, JSON.stringify(originalLog)]);
  } else assert.equal(operation, "verify");
  const [row] = await db.query("SELECT id, version, enabled, deleted_at, program FROM event_hook WHERE community_id = ? AND name = ?", [id, name]);
  assert.deepEqual(typeof row.program === "string" ? JSON.parse(row.program) : row.program, program);
  if (operation === "prepare") {
    assert.equal(row.version, 7);
    assert.equal(row.enabled, 1);
    assert.equal(row.deleted_at, null);
    console.log("Prepared", tag, "hook", row.id, "version", row.version);
  } else {
    assert.equal(row.version, 8);
    assert.equal(row.enabled, 0);
    assert(row.deleted_at);
    const base = new URL(process.env.PERFECTLY_LIVE_BASE);
    assert.equal(base.hostname, "127.0.0.1");
    const api = async (path, token, data) => {
      const res = await fetch(new URL("/api/v1/" + path, base), {
        method: data ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(5000),
        headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) }, body: JSON.stringify(data),
      });
      const body = await res.json();
      assert.equal(body.code, 0, body.message);
      return body.data;
    };
    assert.equal((await api("health")).disposableAcceptanceDatabase, true);
    const { token } = await api("auth/login", null, { username: "momo", password: "demo12345" });
    assert(!(await api("communities/" + id + "/hooks", token)).some(item => item.id === row.id));
    const ticket = await api("communities/" + id + "/presence-ticket", token, {});
    const socket = new WebSocket(base.origin.replace(/^http/, "ws") + "/ws/communities/" + id + "/presence?ticket=" + ticket.ticket);
    try {
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      await new Promise(resolve => setTimeout(resolve, 700));
    } finally { socket.close(); }
    assert(!(await api("communities/" + id + "/announcements", token)).items.some(item => item.text === name));
    const logs = await api("hooks/" + row.id + "/runs", token);
    assert.equal(logs.total, 1);
    assert.deepEqual(logs.items[0].info, originalLog);
    console.log("PASS A02", tag, "hook", row.id, "disabled and archived at version", row.version, "original JSON and log preserved");
  }
} finally { await db.end(); }
