import assert from "node:assert/strict";
import test from "node:test";
import type {
  AuthSession, ChannelEvents, ChannelHistory, ChannelMessageAck, CustomField, DriveDownload, DriveFileList,
  CardDataRow, CardIssue, CommunityPageDraftState, CommunityPageSchema, GeneratedCardDraft, LeaderboardResult, PageResult, Post,
  EventHook, HookAssistDraft, HookEventDefinition, HookInput, HookLog, PublicProfileCard, UploadResult,
  ModerationItemDetail,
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

test("event hooks scope all changes, retain logs and cannot override post visibility", async () => {
  const { client, state } = fixture();
  const admin = client();
  const guest = client();
  const member = client();
  await admin.login("momo");
  await member.login("demo");
  const root = "/communities/1/hooks";
  const definitions = await admin.read<HookEventDefinition[]>(`${root}/events`);
  assert.equal(definitions.length, 5);
  const event = definitions.find(({ type }) => type === "post.beforeView")!;
  const input: HookInput = { name: "入口限制", eventType: event.type, timeoutMs: 3000, script: "if post.id = 25: deny 暂停开放" };
  await assert.rejects(member.write("POST", root, input), { statusCode: 403 });
  await assert.rejects(admin.read("/communities/2/hooks"), { statusCode: 403 });
  const test = (changes: Partial<HookInput>, sample: unknown = event.sample) =>
    admin.write<HookLog>("POST", `${root}/test`, { input: { ...input, ...changes }, sample });
  assert.equal((await test({})).decision, "DENY");
  assert.equal((await test({ timeoutMs: 1 })).status, "TIMEOUT");
  assert.equal((await test({ script: "log {{post.body}}" })).issues[0].code, "PARAMETER");
  assert.equal((await test({ script: "return true" })).issues[0].code, "RETURN");
  assert.equal((await test({ script: "notify 消息" })).issues[0].code, "OPERATION");
  assert.equal((await test({ script: "other" })).issues[0].line, 1);
  assert.equal((await test({}, { ...event.sample, post: undefined })).status, "INVALID");
  const before = state.notifications?.length;
  const viewed = definitions.find(({ type }) => type === "post.viewed")!;
  assert.equal((await test({ eventType: viewed.type, script: "notify {{post.title}}" }, viewed.sample)).status, "SUCCESS");
  assert.equal(state.notifications?.length, before);
  assert.equal((await test({ eventType: viewed.type, script: "notify 消息" }, { ...viewed.sample, user: null })).status, "FAILED");
  const created = await admin.write<EventHook>("POST", root, input);
  const item = `${root}/${created.id}`;
  assert.equal(created.enabled, false);
  await assert.rejects(guest.read("/posts/25"), { statusCode: 403 });
  await member.read("/posts/25");
  await admin.write("PUT", `${item}/enabled`, { version: 1, enabled: true });
  await assert.rejects(member.read("/posts/25"), { statusCode: 403, message: "暂停开放" });
  await member.read("/posts/24");
  const update = await admin.write<EventHook>("PATCH", item, { ...input, script: "allow", version: 1 });
  assert.deepEqual([update.version, update.enabled], [2, false]);
  await assert.rejects(admin.write("PUT", `${item}/enabled`, { version: 1, enabled: true }), { statusCode: 409 });
  await admin.write("PUT", `${item}/enabled`, { version: 2, enabled: true });
  state.posts.find(({ id }) => id === 25)!.status = "HIDDEN";
  await assert.rejects(guest.read("/posts/25"), { statusCode: 404 });
  await admin.write("PUT", `${item}/enabled`, { version: 2, enabled: false });
  await admin.write("DELETE", `${item}?version=2`);
  assert.ok((await admin.read<PageResult<HookLog>>(`${root}/logs?hookId=${created.id}`)).items.some(({ decision }) => decision === "DENY"));
  const recordEvent = async (eventType: HookInput["eventType"], script: string) => {
    const hook = await admin.write<EventHook>("POST", root, { ...input, name: eventType, eventType, script });
    await admin.write("PUT", `${root}/${hook.id}/enabled`, { version: 1, enabled: true });
  };
  await recordEvent("member.online", "log {{user.displayName}}");
  await recordEvent("post.published", "log {{post.title}}");
  await recordEvent("comment.published", "notify 已发布评论 {{comment.id}}");
  await recordEvent("post.viewed", "notify 已打开 {{post.title}}");
  await member.login("demo");
  const post = await member.write<Post>("POST", "/posts", { communityId: 1, sectionId: 1, title: "社区散步", body: "周末一起看河边的树。" });
  await member.write("POST", `/posts/${post.id}/comments`, { parentId: null, body: "下午见。", attachments: [] });
  await member.read(`/posts/${post.id}`);
  const logs = await admin.read<PageResult<HookLog>>(`${root}/logs?pageSize=100`);
  assert.ok(logs.items.some(({ eventType, source }) => eventType === "member.online" && source === "EVENT"));
  assert.ok(logs.items.some(({ eventType, output }) => eventType === "post.published" && output.includes("社区散步")));
  assert.ok(logs.items.some(({ eventType, status }) => eventType === "post.viewed" && status === "FAILED"));
  assert.ok(state.notifications?.some(({ kind, message }) => kind === "COMMUNITY_HOOK" && message.startsWith("已发布评论 ")));
  const hooksBeforeAssist = await admin.read(root);
  const draft = await admin.write<HookAssistDraft>("POST", `${root}/assist`, {
    kind: "card-action", source: "posts", prompt: "打开帖子详情",
  });
  assert.equal(draft.kind === "card-action" && draft.action, "post-detail");
  assert.deepEqual(await admin.read(root), hooksBeforeAssist);
});

test("generated cards use scoped snapshots, preserve online state and retain generation audit", async () => {
  const { client } = fixture();
  const admin = client();
  const guest = client();
  await admin.login("momo");
  const path = "/communities/1/pages/home";
  const { versions, published } = await admin.read<CommunityPageDraftState>(`${path}/draft`);
  const basePublishedVersionId = versions[0].id;
  const first = await admin.write<GeneratedCardDraft>("POST", `${path}/drafts`, {
    prompt: "两列显示公开帖子和排行榜", baseVersionId: basePublishedVersionId, basePublishedVersionId,
  });
  assert.equal(first.status, "DRAFT");
  assert.equal(first.schema.cards.filter(({ type }) => type === "data").length, 2);
  const second = await admin.write<GeneratedCardDraft>("POST", `${path}/drafts`, {
    prompt: "改成蓝色", baseVersionId: first.audit.id, basePublishedVersionId,
  });
  assert.equal(second.schema.cards.length, first.schema.cards.length);
  assert.equal(second.schema.theme.accent, "ocean");
  await assert.rejects(guest.read(path), { statusCode: 403 });
  assert.deepEqual(await admin.read(path), published);
  await assert.rejects(admin.write("POST", "/communities/1/pages/announcements/drafts", {
    prompt: "改成蓝色", baseVersionId: first.audit.id, basePublishedVersionId: null,
  }), { statusCode: 404 });
  const saved = await admin.write<CommunityPageDraftState>("PUT", `${path}/draft`, { schema: second.schema, generationId: second.audit.id });
  assert.equal(saved.draftGeneration?.id, second.audit.id);
  assert.deepEqual(saved.published, published);
  const online = await admin.write<CommunityPageDraftState>("POST", `${path}/publish`, {
    schema: saved.draftSchema, generationId: second.audit.id,
  });
  assert.deepEqual(online.versions[0].generation, second.audit);
  await assert.rejects(admin.write("POST", `${path}/publish`, { schema: first.schema, generationId: first.audit.id }), { statusCode: 409 });
  const restored = await admin.write<CommunityPageDraftState>("POST", `${path}/rollback`, { versionId: basePublishedVersionId });
  assert.deepEqual(restored.published?.schema, published?.schema);
  assert.equal(restored.versions[1].generation?.id, second.audit.id);
});

test("card data validates paths and isolates published resources and drafts", async () => {
  const { client, state } = fixture();
  const admin = client();
  const guest = client();
  const outsider = client();
  await admin.login("momo");
  await outsider.login("newbie");
  const path = "/communities/1/pages/home";
  const { draftSchema } = await admin.read<CommunityPageDraftState>(`${path}/draft`);
  const schema: CommunityPageSchema = { ...draftSchema, version: 2, cards: [...draftSchema.cards, {
    id: "board", type: "data", title: "步行排名", body: "", action: null,
    binding: { source: "leaderboard", resourceId: 901, titleField: "name", detailField: "rank", pageSize: 2 },
  }] };
  const validation = (input: unknown) => admin.write<CardIssue[]>("POST", `${path}/validate`, { schema: input });
  assert.deepEqual(await validation(schema), []);
  const invalid = structuredClone(schema);
  const binding = invalid.cards.at(-1)!.binding!;
  const index = invalid.cards.length - 1;
  binding.resourceId = 1234;
  assert.equal((await validation(invalid))[0].path, `cards.${index}.binding.resourceId`);
  await assert.rejects(admin.write("POST", `${path}/publish`, { schema: invalid }), { statusCode: 422 });
  Object.assign(binding, { source: "cards.board", script: { nested: { nested: "ignored" } } });
  assert.deepEqual((await validation(invalid)).map(({ path }) => path), [
    `cards.${index}.binding.script`, `cards.${index}.binding.source`,
  ]);
  assert.equal((await validation({ ...schema, version: 9 }))[0].path, "version");
  await assert.rejects(guest.write("POST", `${path}/preview-data`, { binding: schema.cards.at(-1)!.binding, page: 1 }), { statusCode: 401 });
  const online = await admin.write<CommunityPageDraftState>("POST", `${path}/publish`, { schema });
  assert.ok(online.published);
  const rows = `${path}/card-data/board?versionNo=${online.published.versionNo}`;
  assert.ok((await admin.read<PageResult<CardDataRow>>(rows)).total > 0);
  await admin.write("PUT", `${path}/draft`, { schema: draftSchema });
  assert.ok((await admin.read<PageResult<CardDataRow>>(rows)).total > 0);
  schema.cards.at(-1)!.binding!.audience = "members";
  const memberPage = await admin.write<CommunityPageDraftState>("POST", `${path}/publish`, { schema });
  const memberRows = `${path}/card-data/board?versionNo=${memberPage.published!.versionNo}`;
  await assert.rejects(guest.read(memberRows), { statusCode: 403 });
  await assert.rejects(outsider.read(memberRows), { statusCode: 403 });
  assert.ok((await admin.read<PageResult<CardDataRow>>(memberRows)).total > 0);
  state.leaderboards![0].active = false;
  await assert.rejects(admin.read(memberRows), { statusCode: 404 });
  await assert.rejects(admin.read(`${path}/card-data/board?versionNo=99`), { statusCode: 409 });
});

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
  await assert.rejects(guest.read("/communities/1/files"), { statusCode: 403 });
  const publicFiles = await member.read<DriveFileList>("/communities/1/files");
  assert.equal(publicFiles.items[0].id, file.id);
  assert.equal(publicFiles.canUpload, true);
  assert.equal("storageKey" in publicFiles.items[0], false);
  await assert.rejects(guest.read("/communities/2/files"), { statusCode: 403 });
  const original = await member.read<DriveDownload>(download);
  assert.equal(await (await member.read<Blob>(original.url)).text(), "route notes");
  await assert.rejects(guest.read(`/files/${file.id}/content?variant=original`), { statusCode: 403 });
  const linked = await member.write<Post>("POST", "/posts", { communityId: 1, sectionId: 1, title: "社区资料", body: "", attachments: [{ fileId: file.id }] });
  await assert.rejects(member.write("POST", "/posts", { communityId: 2, sectionId: 3, body: "", attachments: [{ fileId: file.id }] }), { statusCode: 403 });
  await member.write("POST", "/posts/25/comments", { parentId: null, body: null, attachments: [{ fileId: file.id }] });
  await member.write("PATCH", `/posts/${linked.id}`, { body: "保留正文", attachments: [] });
  assert.equal((await member.read<Blob>(original.url)).size, file.size);

  mock.enqueue({ method: "POST", path: "/files", media: { private: true } });
  const privateFile = await upload();
  await assert.rejects(guest.read(`/files/${privateFile.id}/download?communityId=1`), { statusCode: 403 });
  await assert.rejects(member.write("POST", "/posts", { communityId: 1, sectionId: 1, body: "", attachments: [{ fileId: privateFile.id }] }), { statusCode: 409 });
  state.files![privateFile.id].summary.size = publicFiles.quota.maxBytes;
  const whilePrivateIsFull = await upload();
  state.files![privateFile.id].summary.size = privateFile.size;
  state.files![file.id].summary.size = publicFiles.quota.maxBytes;
  await assert.rejects(upload(), { statusCode: 409 });
  state.files![file.id].summary.size = file.size;
  await member.write("DELETE", "/communities/1/files/" + whilePrivateIsFull.id);
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(original.expiresAt) + 1 });
  await assert.rejects(member.read(original.url), { statusCode: 410 });
  t.mock.timers.reset();
  const active = await member.read<DriveDownload>(download);
  await member.write("DELETE", `/communities/1/files/${file.id}`);
  await assert.rejects(member.read(active.url), { statusCode: 404 });
  assert.equal((await member.read<DriveFileList>("/communities/1/files")).items.some(({ id }) => id === file.id), false);
});

test("a pending cloud file can be sent by its uploader and updates the same channel message on review", async () => {
  const { client, mock } = fixture();
  const uploader = client();
  const reviewer = client();
  const guest = client();
  await uploader.login("demo");
  await reviewer.login("momo");
  const data = new FormData();
  data.set("purpose", "DRIVE");
  data.set("communityId", "1");
  data.set("file", new File(["opaque data"], "example.custom"));
  mock.enqueue({ method: "POST", path: "/files", moderation: { status: "SUCCESS", risk: "HIGH" } });
  const { file } = await uploader.write<UploadResult>("POST", "/files", data);
  assert.equal(file.reviewStatus, "PENDING");
  const download = `/files/${file.id}/download?communityId=1`;
  await assert.rejects(guest.read(download), { statusCode: 403 });
  const message = { clientRequestId: "pending-file", body: null, attachments: [{ fileId: file.id }] };
  await assert.rejects(reviewer.write("POST", "/channels/701/messages", message), { statusCode: 409 });
  const sent = await uploader.write<ChannelMessageAck>("POST", "/channels/701/messages", message);
  assert.equal(sent.message.attachments[0].file.reviewStatus, "PENDING");
  const snapshot = await reviewer.read<ChannelHistory>("/channels/701/messages");
  const path = `/management/moderation/files/${file.id}`;
  const item = await reviewer.read<ModerationItemDetail>(path);
  await reviewer.write("POST", path + "/review", { revision: item.revision, reason: "文件检查通过", verdict: "PASS" });
  const events = await reviewer.read<ChannelEvents>(`/channels/701/events?after=${snapshot.cursor}`);
  assert.equal(events.events[0].message.id, sent.message.id);
  assert.equal(events.events[0].message.attachments[0].file.reviewStatus, "PUBLISHED");
  const ticket = await reviewer.read<DriveDownload>(download);
  assert.equal(await (await reviewer.read<Blob>(ticket.url)).text(), "opaque data");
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
  assert.equal((await send(first, "immediate")).message.status, "PUBLISHED");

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
  await assert.rejects(first.read("/communities/1/channels"), { statusCode: 403 });
  await assert.rejects(first.read(`${root}/events?after=${latest.cursor}`), { statusCode: 403 });
});

test("public rankings inherit numeric defaults and preserve member overrides", async () => {
  const { client } = fixture();
  const admin = client();
  const member = client();
  const guest = client();
  await admin.login("momo");
  await member.login("demo");
  const root = "/communities/1";
  const write = (actor = member, values: unknown[] = []) => actor.write("PUT", `${root}/custom-fields/values/1`, { values });
  await assert.rejects(write(member, [{ fieldId: 802, value: 22 }, { fieldId: 803, value: "私有" }]), { statusCode: 403 });
  await assert.rejects(guest.read(root + "/leaderboards"), { statusCode: 403 });
  const publicBoard = async () => (await member.read<LeaderboardResult[]>(`${root}/leaderboards`))[0];
  assert.deepEqual((await publicBoard()).entries.map(({ value }) => value), [18, 12]);
  await write(admin, [{ fieldId: 803, value: "只有管理员可读" }]);
  await write(member, [{ fieldId: 802, value: 18 }]);
  assert.deepEqual((await publicBoard()).entries.map(({ rank, user }) => [rank, user.id]), [[1, 1], [1, 2]]);
  await write(member, [{ fieldId: 802, value: null }]);
  assert.deepEqual((await publicBoard()).entries.map(({ user, value }) => [user.id, value]), [[2, 18], [1, 0]]);
  await admin.write("PATCH", `${root}/custom-fields/802`, { defaultValue: 25 });
  assert.deepEqual((await publicBoard()).entries.map(({ value }) => value), [25, 18]);
  await admin.write("PATCH", `${root}/custom-fields/802`, { defaultValue: null });
  assert.deepEqual((await publicBoard()).entries.map(({ user }) => user.id), [2]);
  await admin.write("PATCH", `${root}/custom-fields/802`, { defaultValue: 0 });
  const card = () => member.read<PublicProfileCard>(`${root}/profile-card/1`);
  assert.equal((await card()).fields.some(({ id }) => id === 803), false);
  assert.equal((await card()).fields.find(({ id }) => id === 802)?.value, 0);
  const valid = { key: "joiningDate", name: "加入日期", description: "", type: "DATE", defaultValue: "2026-02-28",
    visibility: "MEMBERS", editPermissions: { self: true, admin: true, hook: false }, required: false, limits: { earliest: "2026-01-01" } };
  const field = await admin.write<CustomField>("POST", `${root}/custom-fields`, valid);
  await assert.rejects(admin.write("POST", `${root}/custom-fields`, valid), { statusCode: 409 });
  await assert.rejects(write(member, [{ fieldId: field.id, value: "2026-02-30" }]), { statusCode: 422 });
  const { visibility: _visibility, ...defaultDefinition } = valid;
  const empty = await admin.write<CustomField>("POST", `${root}/custom-fields`, {
    ...defaultDefinition, key: "nextWalk", name: "下次出行", defaultValue: null,
  });
  assert.equal(empty.visibility, "PUBLIC");
  assert.deepEqual((await card()).fields.map(({ id }) => id), [801, 802, field.id, empty.id]);
  assert.equal((await card()).fields.find(({ id }) => id === empty.id)?.value, null);
  assert.deepEqual((await member.read<PublicProfileCard>(`${root}/profile-card/1`)).fields.map(({ id }) => id), [801, 802, field.id, empty.id]);
  await assert.rejects(admin.write("POST", `${root}/leaderboards`, { name: "私有榜", fieldId: 803, period: "ALL_TIME", sort: "DESC", limit: 10 }), { statusCode: 422 });
  await assert.rejects(member.write("PUT", "/communities/2/custom-fields/values/1", { values: [{ fieldId: 802, value: 10 }] }), { statusCode: 404 });
  await admin.write("PATCH", `${root}/custom-fields/802`, { active: false });
  assert.equal(await publicBoard(), undefined);
  assert.deepEqual((await card()).fields.map(({ id }) => id), [801, field.id, empty.id]);
});
