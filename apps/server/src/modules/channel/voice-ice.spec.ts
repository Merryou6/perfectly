import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { issueVoiceIce } from "./voice-ice";

const testSecret = "ephemeral-turn-unit-fixture-not-deployed";
const caller = { userId: 13, roomId: 4 };
const now = 1_800_000_000_235;

test("issues coturn REST compatible time-limited credentials without returning the shared secret", () => {
  const config = issueVoiceIce("turn:relay.invalid?transport=tcp,stun:stun.invalid,turn:relay.invalid?transport=tcp", testSecret, "120", caller, now);
  assert.deepEqual(config.servers.map(({ urls }) => urls), ["turn:relay.invalid?transport=tcp", "stun:stun.invalid"]);
  assert.equal(config.expiresAt, 1_800_000_120_000);
  const relay = config.servers[0];
  assert.equal(relay.username, "1800000120:13.4");
  assert.equal(relay.credential, createHmac("sha1", testSecret).update(relay.username).digest("base64"));
  assert(!JSON.stringify(config).includes(testSecret));
  assert.equal(config.servers[1].credential, undefined);
  assert.notEqual(issueVoiceIce("turn:relay.invalid", testSecret, "120", { ...caller, roomId: 5 }, now).servers[0].credential, relay.credential);
});

test("falls back to STUN/direct connectivity rather than sending permanent or weak TURN credentials", () => {
  const urls = "turn:relay.invalid,stuns:stun.invalid,https://invalid.test";
  for (const secret of [undefined, "", "test"]) {
    assert.deepEqual(issueVoiceIce(urls, secret, 120, caller, now), { servers: [{ urls: "stuns:stun.invalid" }] });
  }
  assert.equal(issueVoiceIce(urls, testSecret, "90000", caller, now).expiresAt, 1_800_000_900_000);
});
