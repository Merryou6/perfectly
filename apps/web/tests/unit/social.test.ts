import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AuthSession, CommentWriteResult, FriendRelationship, ManagedJoinRequest, ModerationItemDetail, NotificationPage,
  NotificationReadResult, NotificationTarget, PageResult, PublicUserProfile,
} from "@perfectly/contracts";
import { createFixtures } from "../../src/mocks/fixtures";
import { createMockTransport } from "../../src/mocks/transport";
import { createRequest, type TransportRequest } from "../../src/services/transport";

function setup() {
  const state = createFixtures();
  const mock = createMockTransport({ initialState: state });
  let token = "";
  const request = createRequest(mock.send, { getToken: () => token, invalidate: () => { token = ""; } });
  const login = async (username: string) => {
    token = (await request<AuthSession>({ path: "/auth/login", method: "POST", data: { username, password: "demo12345" } })).token;
  };
  const read = <T>(path: string) => request<T>({ path, auth: true });
  const write = <T>(method: TransportRequest["method"], path: string, data?: object) => request<T>({ method, path, auth: true, data });
  return { login, read, write };
}

test("friend requests enforce both sides and respect handled state", async () => {
  const { read, write, login } = setup();
  await assert.rejects(read("/friends"), { statusCode: 401 });
  await login("demo");
  await assert.rejects(write("POST", "/friends/requests", { userId: 1 }), { statusCode: 400 });
  await assert.rejects(write("POST", "/friends/requests", { userId: 8 }), { statusCode: 404 });
  const first = await write<FriendRelationship>("POST", "/friends/requests", { userId: 2 });
  await assert.rejects(write("POST", "/friends/requests", { userId: 2 }), { statusCode: 409 });
  const review = (id: number, decision: "ACCEPT" | "REJECT") =>
    write<FriendRelationship>("PATCH", `/friends/requests/${id}`, { decision });
  await assert.rejects(review(first.id, "ACCEPT"), { statusCode: 404 });
  await assert.rejects(read("/notifications/1/target"), { statusCode: 404 });
  await assert.rejects(write("PATCH", "/notifications/1/read"), { statusCode: 404 });
  await login("momo");
  await assert.rejects(write("POST", "/friends/requests", { userId: 1 }), { statusCode: 409 });
  assert.equal((await review(first.id, "REJECT")).status, "REJECTED");
  await assert.rejects(review(first.id, "ACCEPT"), { statusCode: 409 });
  const firstRead = await write<NotificationReadResult>("PATCH", "/notifications/1/read");
  assert.ok(firstRead.notification.readAt);
  assert.equal(firstRead.unreadCount, 0);
  assert.deepEqual(await write("PATCH", "/notifications/1/read"), firstRead);

  await login("demo");
  const ownView = await read<PublicUserProfile>("/users/2/public");
  assert.equal(ownView.relationship?.status, "REJECTED");
  assert.equal("role" in ownView.user, false);
  const second = await write<FriendRelationship>("POST", "/friends/requests", { userId: 2 });
  await login("momo");
  await review(second.id, "ACCEPT");
  assert.equal((await read<PageResult<FriendRelationship>>("/friends")).items[0].user.id, 1);
  await login("demo");
  assert.equal((await read<PageResult<FriendRelationship>>("/friends")).items[0].user.id, 2);
  await assert.rejects(write("POST", "/friends/requests", { userId: 2 }), { statusCode: 409 });
  await write("DELETE", "/friends/2");
  await login("momo");
  assert.deepEqual((await read<PageResult<FriendRelationship>>("/friends")).items, []);
});

test("join, reply and moderation events create scoped notifications and expire targets", async () => {
  const { read, write, login } = setup();
  await login("newbie");
  await write("POST", "/communities/3/join", { reason: "分享读书笔记" });
  await login("momo");
  let notices = await read<NotificationPage>("/notifications?pageSize=1");
  assert.equal(notices.unreadCount, 1);
  const joinId = notices.items[0].id;
  const join = await read<NotificationTarget>(`/notifications/${joinId}/target`);
  assert.equal(join.type, "JOIN_REQUEST");
  if (join.type !== "JOIN_REQUEST") throw Error("Wrong target");
  await write<ManagedJoinRequest>("POST", `/management/communities/3/join-requests/${join.requestId}/review`,
    { decision: "APPROVE", reason: "欢迎加入" });
  assert.equal(await read(`/notifications/${joinId}/target`), null);
  const { comment } = await write<CommentWriteResult>("POST", "/posts/25/comments", {
    parentId: 521, body: "这周河边的路灯已经修好。", attachments: [],
  });
  assert.ok(comment);
  await login("demo");
  notices = await read<NotificationPage>("/notifications");
  assert.equal(notices.items[0].kind, "REPLY");
  const replyId = notices.items[0].id;
  assert.deepEqual(await read(`/notifications/${replyId}/target`), { type: "POST", postId: 25, commentId: comment.id });
  await login("momo");
  const detail = await read<ModerationItemDetail>(`/management/moderation/comments/${comment.id}`);
  await write("POST", `/management/moderation/comments/${comment.id}/review`,
    { verdict: "HIDE", revision: detail.revision, reason: "复核记录测试" });
  notices = await read<NotificationPage>("/notifications?pageSize=1");
  assert.equal(notices.items[0].kind, "MODERATION_RESULT");
  assert.equal((await read<NotificationPage>("/notifications?pageSize=1&page=2")).items[0].id, joinId);
  await login("demo");
  assert.equal(await read(`/notifications/${replyId}/target`), null);
  assert.equal((await read<NotificationPage>("/notifications")).items[0].id, replyId);
  await login("newbie");
  notices = await read<NotificationPage>("/notifications");
  assert.deepEqual(notices.items.map(({ kind }) => kind), ["JOIN_RESULT"]);
  assert.deepEqual(await read(`/notifications/${notices.items[0].id}/target`), { type: "COMMUNITY", communityId: 3 });
});
