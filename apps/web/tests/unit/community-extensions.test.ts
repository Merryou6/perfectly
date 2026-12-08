import assert from "node:assert/strict";
import test from "node:test";
import type {
  AuthSession, ChannelEvents, ChannelHistory, ChannelMessageAck, CustomField, DriveDownload, DriveFileList,
  LeaderboardResult, Post, PublicProfileCard, UploadResult,
} from "@perfectly/contracts";
import { createFixtures } from "../../src/mocks/fixtures";
import { createMockTransport } from "../../src/mocks/transport";
import { createRequest } from "../../src/services/transport";

function fixture() {
  const state = createFixtures();
  const mock = createMockTransport({ initialState: state });
  const client = () => {
    let token = "";
    const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
    return {
      read: <T>(path: string) => request<T>({ path, auth: true }),
      write: <T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, data?: unknown) =>
        request<T>({ path, method, data, auth: true }),
      login: async (username: string) => {
        const result = await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password: "demo12345" } });
        token = result.token;
      },
    };
  };
  return { state, mock, client };
}

test("drive scope, quota, unlinked file bytes and timed downloads", async (t) => {
  const { state, client, mock } = fixture();
  const guest = client();
  const member = client();
  const stranger = client();
  await member.login("demo");
  await stranger.login("newbie");
  const upload = (actor = member) => {
    const data = new FormData();
    data.set("purpose", "DRIVE");
    data.set("communityId", "1");
    data.set("file", new File(["route notes"], "route.txt", { type: "text/plain" }));
    return actor.write<UploadResult>("POST", "/files", data).then(({ file }) => file);
  };
  await assert.rejects(upload(stranger), { statusCode: 403 });
  const file = await upload();
  const download = `/files/${file.id}/download?communityId=1`;
  const publicFiles = await guest.read<DriveFileList>("/communities/1/files");
  assert.equal(publicFiles.items[0].id, file.id);
  assert.equal(publicFiles.canUpload, false);
  assert.equal("storageKey" in publicFiles.items[0], false);
  assert.equal((await guest.read<DriveFileList>("/communities/2/files")).items.length, 0);
  const original = await guest.read<DriveDownload>(download);
  assert.equal(await (await guest.read<Blob>(original.url)).text(), "route notes");
  await assert.rejects(guest.read(`/files/${file.id}/content?variant=original`), { statusCode: 403 });
  const linked = await member.write<Post>("POST", "/posts", { communityId: 1, sectionId: 1, body: "", attachments: [{ fileId: file.id }] });
  await assert.rejects(member.write("POST", "/posts", { communityId: 2, sectionId: 3, body: "", attachments: [{ fileId: file.id }] }), { statusCode: 403 });
  await member.write("POST", "/posts/25/comments", { parentId: null, body: null, attachments: [{ fileId: file.id }] });
  await member.write("PATCH", `/posts/${linked.id}`, { body: "保留正文", attachments: [] });
  assert.equal((await guest.read<Blob>(original.url)).size, file.size);

  mock.enqueue({ method: "POST", path: "/files", media: { private: true } });
  const privateFile = await upload();
  await assert.rejects(guest.read(`/files/${privateFile.id}/download?communityId=1`), { statusCode: 403 });
  await assert.rejects(member.write("POST", "/posts", { communityId: 1, sectionId: 1, body: "", attachments: [{ fileId: privateFile.id }] }), { statusCode: 409 });
  state.files![privateFile.id].summary.size = publicFiles.quota.maxBytes;
  await assert.rejects(upload(), { statusCode: 413 });
  state.files![privateFile.id].summary.size = privateFile.size;
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(original.expiresAt) + 1 });
  await assert.rejects(guest.read(original.url), { statusCode: 410 });
  t.mock.timers.reset();
  const active = await guest.read<DriveDownload>(download);
  await member.write("DELETE", `/communities/1/files/${file.id}`);
  await assert.rejects(guest.read(active.url), { statusCode: 404 });
  assert.equal((await guest.read<DriveFileList>("/communities/1/files")).items.length, 0);
});

test("channel ACK scope, catch-up, history retention, deletion and revoked access", async () => {
  const { state, mock, client } = fixture();
  const first = client();
  const second = client();
  const outsider = client();
  await first.login("demo");
  await second.login("momo");
  await outsider.login("newbie");
  const root = "/channels/701";
  await assert.rejects(outsider.read(`${root}/messages`), { statusCode: 403 });
  const snapshot = await first.read<ChannelHistory>(`${root}/messages`);
  const send = (actor = first, id = "test", text = "频道消息") => actor.write<ChannelMessageAck>("POST", `${root}/messages`, {
    clientRequestId: id, body: text, attachments: [],
  });
  const a = await send();
  assert.equal((await send()).message.id, a.message.id);
  const peer = await send(second);
  assert.notEqual(peer.message.id, a.message.id);
  const since = await first.read<ChannelEvents>(`${root}/events?after=${snapshot.cursor}`);
  assert.deepEqual(since.events.map(({ message }) => message.id), [a.message.id, peer.message.id]);
  assert.equal(since.events[1].message.clientRequestId, undefined);
  await assert.rejects(first.write("DELETE", `${root}/messages/${peer.message.id}`), { statusCode: 403 });
  await second.write("DELETE", `${root}/messages/${peer.message.id}`);
  const deleted = await first.read<ChannelEvents>(`${root}/events?after=${since.cursor}`);
  assert.equal(deleted.events[0].message.status, "DELETED");
  assert.equal(deleted.events[0].message.body, null);
  mock.enqueue({ method: "POST", path: `${root}/messages`, moderation: { status: "SUCCESS", risk: "HIGH" } });
  await assert.rejects(send(first, "moderated"), { statusCode: 422 });

  for (let index = 0; index < 21; index++) await send(first, `history-${index}`);
  const latest = await first.read<ChannelHistory>(`${root}/messages`);
  const older = await first.read<ChannelHistory>(`${root}/messages?before=${latest.olderBefore}`);
  assert.equal(latest.items.length, 20);
  assert.ok(older.items.every(({ id }) => id < latest.items[0].id));
  state.channelMessages![0].createdAt = "2000-01-01T00:00:00.000Z";
  assert.equal((await first.read<ChannelHistory>(`${root}/messages?before=${latest.olderBefore}`)).items.some(({ id }) => id === 702), false);
  state.viewers["1:1"].membership!.postingRestricted = true;
  assert.equal((await first.read<ChannelEvents>(`${root}/events?after=${latest.cursor}`)).send.allowed, false);
  await assert.rejects(send(first, "muted"), { statusCode: 403 });
  state.viewers["1:1"].membership!.status = "LEFT";
  assert.equal((await first.read<{ items: unknown[] }>("/communities/1/channels")).items.length, 0);
  await assert.rejects(first.read(`${root}/events?after=${latest.cursor}`), { statusCode: 403 });
});

test("custom fields stay scoped and public rankings omit private, invalid and empty data", async () => {
  const { client } = fixture();
  const admin = client();
  const member = client();
  const guest = client();
  await admin.login("momo");
  await member.login("demo");
  const root = "/communities/1";
  const write = (actor = member, values: unknown[] = []) => actor.write("PUT", `${root}/custom-fields/values/1`, { values });
  await assert.rejects(write(member, [{ fieldId: 802, value: 22 }, { fieldId: 803, value: "私有" }]), { statusCode: 403 });
  const publicBoard = async () => (await guest.read<LeaderboardResult[]>(`${root}/leaderboards`))[0];
  assert.deepEqual((await publicBoard()).entries.map(({ value }) => value), [18, 12]);
  await write(admin, [{ fieldId: 803, value: "只有管理员可读" }]);
  await write(member, [{ fieldId: 802, value: 18 }]);
  assert.deepEqual((await publicBoard()).entries.map(({ rank, user }) => [rank, user.id]), [[1, 1], [1, 2]]);
  await write(member, [{ fieldId: 802, value: null }]);
  assert.deepEqual((await publicBoard()).entries.map(({ user }) => user.id), [2]);
  const card = () => guest.read<PublicProfileCard>(`${root}/profile-card/1`);
  assert.equal((await card()).fields.some(({ id }) => id === 803), false);
  assert.equal((await card()).fields.find(({ id }) => id === 802)?.value, 0);
  const valid = { key: "joiningDate", name: "加入日期", description: "", type: "DATE", defaultValue: "2026-02-28",
    visibility: "MEMBERS", editableBy: "USER", required: false, limits: { earliest: "2026-01-01" } };
  const field = await admin.write<CustomField>("POST", `${root}/custom-fields`, valid);
  await assert.rejects(admin.write("POST", `${root}/custom-fields`, valid), { statusCode: 409 });
  await assert.rejects(write(member, [{ fieldId: field.id, value: "2026-02-30" }]), { statusCode: 422 });
  await admin.write("PUT", `${root}/profile-card`, { fieldIds: [field.id, 802, 801] });
  assert.deepEqual((await card()).fields.map(({ id }) => id), [802, 801]);
  assert.deepEqual((await member.read<PublicProfileCard>(`${root}/profile-card/1`)).fields.map(({ id }) => id), [field.id, 802, 801]);
  await assert.rejects(admin.write("POST", `${root}/leaderboards`, { name: "私有榜", fieldId: 803, period: "ALL_TIME", sort: "DESC", limit: 10 }), { statusCode: 422 });
  await assert.rejects(member.write("PUT", "/communities/2/custom-fields/values/1", { values: [{ fieldId: 802, value: 10 }] }), { statusCode: 404 });
  await admin.write("PATCH", `${root}/custom-fields/802`, { active: false });
  assert.equal(await publicBoard(), undefined);
  assert.deepEqual((await card()).fields.map(({ id }) => id), [801]);
});
