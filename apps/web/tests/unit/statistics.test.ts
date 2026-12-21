import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthSession, StatisticsReport } from "@perfectly/contracts";
import { createMockTransport } from "../../src/mocks/transport";
import { createRequest } from "../../src/services/transport";

test("statistics enforce scope, date bounds and distinct daily counts", async () => {
  const mock = createMockTransport();
  let token = "";
  const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
  const login = async (username: string) => {
    token = (await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password: "demo12345" } })).token;
  };
  const read = (scope = "", from = "2026-12-01", to = "2026-12-05") =>
    request<StatisticsReport>({ path: `/admin/statistics?dateFrom=${from}&dateTo=${to}${scope}`, auth: true });
  await login("newbie");
  await assert.rejects(read("&communityId=1"), { statusCode: 403 });
  await login("momo");
  const local = await read("&communityId=1");
  assert.deepEqual(local.days.map(({ metrics }) => metrics?.posts ?? null), [4, 0, null, 8, 6]);
  assert.deepEqual(local.breakdown.map(({ posts, comments }) => [posts, comments]), [[13, 30], [5, 11]]);
  await assert.rejects(read(), { statusCode: 403 });
  await assert.rejects(read("&communityId=2"), { statusCode: 403 });
  await login("admin");
  const global = await read();
  assert.deepEqual(global.days[0].metrics, { totalUsers: 12000, newUsers: 8, activeUsers: 7, posts: 6 });
  assert.equal(global.days[0].metrics!.activeUsers, local.days[0].metrics!.activeUsers +
    (await read("&communityId=2")).days[0].metrics!.activeUsers - 1);
  assert.deepEqual((await read("", "2026-12-02", "2026-12-02")).breakdown.map(({ posts }) => posts), [0, 0]);
  assert.deepEqual((await read("", "2026-12-03", "2026-12-03")).breakdown, []);
  assert.equal((await read("", "2026-01-01", "2027-01-01")).days.length, 366);
  for (const [from, to] of [["2026-02-30", "2026-03-01"], ["2026-12-03", "2026-12-02"], ["2026-01-01", "2027-01-02"]]) {
    await assert.rejects(read("", from, to), { statusCode: 400 });
  }
});
