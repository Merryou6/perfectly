import assert from "node:assert/strict";
import test from "node:test";
import { activityRemaining, refreshAtBoundary } from "../../src/pages/post-detail/activity-clock";

test("activity countdown rounds up, displays multi-day intervals, and never falls below zero", () => {
  const deadline = "2026-12-11T00:00:00.000Z";
  const end = Date.parse(deadline);
  assert.deepEqual(activityRemaining(deadline, end - 86461001), { seconds: 86462, label: "1 天 00:01:02" });
  assert.deepEqual(activityRemaining(deadline, end - 1), { seconds: 1, label: "00:00:01" });
  assert.deepEqual(activityRemaining(deadline, end + 100), { seconds: 0, label: "00:00:00" });
  assert.equal(activityRemaining("invalid", end), null);
});

test("boundary refresh recovers from a network failure and a stale server response", async () => {
  const controller = new AbortController();
  let requests = 0;
  const activity = await refreshAtBoundary(async () => {
    requests++;
    if (requests === 1) throw new Error("transient disconnect");
    if (requests === 2) return null;
    return { status: "OPEN" };
  }, controller.signal, [0, 0, 0]);
  assert.deepEqual(activity, { status: "OPEN" });
  assert.equal(requests, 3);
});

test("boundary refresh exhausts its budget and stops when the page leaves", async () => {
  const controller = new AbortController();
  let requests = 0;
  const refresh = async () => { requests++; return null; };
  assert.equal(await refreshAtBoundary(refresh, controller.signal, [0, 0]), null);
  assert.equal(requests, 2);
  const aborted = refreshAtBoundary(refresh, controller.signal, [10_000]);
  controller.abort();
  assert.equal(await aborted, null);
  assert.equal(requests, 2);
});
