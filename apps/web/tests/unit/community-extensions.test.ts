import assert from "node:assert/strict";
import test from "node:test";
import type {
  AuthSession, ChannelEvents, ChannelHistory, ChannelMessageAck, DriveDownload, DriveFileList, Post, UploadResult,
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
