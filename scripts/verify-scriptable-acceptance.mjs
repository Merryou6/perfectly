// Scriptable acceptance checks for the S-list (API / state / permission assertions).
// Runs only against a disposable local acceptance database and loopback base URL.
// It creates unique test users, communities, posts, files and settings; never run against production data.
// Runtime preconditions:
// - API seeded with demo/momo/admin accounts (password demo12345) and disposable DB flags + perfectly_test_* database.
// - For S-MOD-03/04/07 the API must point at apps/server/tests/model-fixture.mjs (fixture-moderation) via AI_BASE_URL.
// - ffmpeg and ffprobe on PATH; UPLOAD_DIR must not contain a dot-directory segment (Express dotfile policy).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { openAsBlob } from "node:fs";
import { rm, truncate, open } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const base = process.env.PERFECTLY_LIVE_BASE;
const url = base && new URL(base);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !url || url.hostname !== "127.0.0.1" || url.protocol !== "http:") {
  throw new Error("Set PERFECTLY_LIVE_DISPOSABLE=yes and PERFECTLY_LIVE_BASE=http://127.0.0.1:<port> for an isolated DB.");
}
const apiBase = base.replace(/\/$/, "") + "/api/v1";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixtureImage = path.join(root, "apps/web/tests/fixtures/sample-image.png");
const password = "demo12345";
const runId = (Date.now().toString(36) + Math.random().toString(36).slice(2, 5)).toLowerCase();
const pass = "Abcd1234";

const health = await fetch(apiBase + "/health").then((response) => response.json());
assert.equal(health.code, 0, "health code");
assert.equal(health.data?.disposableAcceptanceDatabase, true,
  "Refusing to write: API did not verify an isolated perfectly_test_* database.");

async function request(route, { token, method, data, form, status } = {}) {
  const verb = method ?? (data === undefined && form === undefined ? "GET" : "POST");
  const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let body;
  if (form !== undefined) body = form;
  else if (data !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(data);
  }
  const response = await fetch(`${apiBase}/${route}`, { method: verb, headers, body, redirect: "error" });
  const payload = await response.json().catch(() => null);
  if (status !== undefined) {
    assert.equal(response.status, status, `${verb} ${route}: expected ${status}, got ${response.status} ${payload?.message}`);
    assert.equal(payload?.code, status, `${verb} ${route}: error code mismatch`);
    return payload;
  }
  assert.equal(payload?.code, 0, `${verb} ${route}: ${response.status} ${payload?.message}`);
  return payload.data;
}

const login = (username, secret = password) =>
  request("auth/login", { data: { username, password: secret } });
async function register(username, secret = pass) {
  return request("auth/register", { data: { username, password: secret } });
}
async function newUser(prefix) {
  const username = (prefix + runId).slice(0, 32);
  const registered = await register(username, pass);
  return { username, password: pass, token: registered.token, user: registered.user };
}
async function uploadFile(token, communityId, file, fields = {}, status) {
  const form = new FormData();
  if (typeof file === "string") {
    form.set("file", await openAsBlob(file, { type: fields.mimeType ?? "image/png" }), fields.name ?? path.basename(file));
  } else {
    form.set("file", new Blob([file.bytes], { type: file.mimeType }), file.name);
  }
  for (const [key, value] of Object.entries(fields)) {
    if (key === "name" || key === "mimeType") continue;
    form.set(key, String(value));
  }
  form.set("communityId", String(communityId));
  return request("files", { token, method: "POST", form, status });
}
async function waitFile(token, id, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const file = await request(`files/${id}`, { token });
    if (file.status === "READY" || file.status === "FAILED") return file;
    if (Date.now() > deadline) throw new Error(`file ${id} did not finish processing`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}

const passed = [];
async function check(id, description, run) {
  await run();
  passed.push({ id, description });
  console.log(`PASS ${id} ${description}`);
}

const adminLogin = await login("admin");
const momoLogin = await login("momo");

// ---------------------------------------------------------------------------
// AUTH
// ---------------------------------------------------------------------------
await check("S-AUTH-01", "注册用户名/密码边界与响应脱敏", async () => {
  await request("auth/register", { data: { username: "ab", password: pass }, status: 400 });
  await request("auth/register", { data: { username: "a".repeat(33), password: pass }, status: 400 });
  let r3;
  for (let attempt = 0; attempt < 20 && !r3; attempt++) {
    const three = ("z" + Math.random().toString(36).replace(/[^a-z0-9]/g, "") + "00").slice(0, 3);
    const response = await fetch(`${apiBase}/auth/register`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: three, password: pass }),
    });
    if (response.ok) r3 = (await response.json()).data;
    else if (response.status !== 409) throw new Error(`3-char register failed: ${response.status}`);
  }
  assert(r3, "could not allocate a 3-character username");
  const thirtyTwo = ("u" + runId + "x".repeat(32)).slice(0, 32);
  const r32 = await register(thirtyTwo, pass);
  for (const item of [r3, r32]) {
    assert(!JSON.stringify(item).includes(pass), "password must not leak");
    assert(!JSON.stringify(item).includes("passwordHash"), "password hash must not leak");
  }
  const candidate = await newUser("pw");
  await request("auth/register", { data: { username: "p1" + runId, password: "Abc1234" }, status: 400 });
  await request("auth/register", { data: { username: "p2" + runId, password: "abcdefgh" }, status: 400 });
  await request("auth/register", { data: { username: "p3" + runId, password: "a".repeat(73) }, status: 400 });
  await request("auth/register", { data: { username: candidate.username, password: pass }, status: 409 });
});

await check("S-AUTH-02", "登录错误一致、连续失败锁定", async () => {
  const lockUser = await newUser("lock");
  const knownWrong = await request("auth/login", { data: { username: lockUser.username, password: "WrongPass9" }, status: 401 });
  const unknownWrong = await request("auth/login", { data: { username: "no-such-" + runId, password: "WrongPass9" }, status: 401 });
  assert.equal(knownWrong.message, unknownWrong.message);
  for (let attempt = 0; attempt < 4; attempt++) {
    await request("auth/login", { data: { username: lockUser.username, password: "WrongPass9" }, status: 401 });
  }
  const locked = await request("auth/login", { data: { username: lockUser.username, password: pass }, status: 401 });
  assert.match(locked.message, /临时锁定/);
});

await check("S-AUTH-03/04/05/06/07", "资料白名单、头像清空、改密撤销会话、退出、未登录 401", async () => {
  const authUser = await newUser("auth");
  await request("users/me", { token: authUser.token, method: "PATCH", data: { role: "ADMIN" }, status: 400 });
  const avatar = "https://example.com/" + runId + ".png";
  const updated = await request("users/me", { token: authUser.token, method: "PATCH", data: { displayName: "验收用户", avatarUrl: avatar } });
  assert.equal(updated.displayName, "验收用户");
  assert.equal(updated.avatarUrl, avatar);
  const cleared = await request("users/me", { token: authUser.token, method: "PATCH", data: { avatarUrl: null } });
  assert.equal(cleared.avatarUrl, null);
  await request("users/me/password", { token: authUser.token, method: "PATCH", data: { oldPassword: "WrongPass9", newPassword: "Newpass@123" }, status: 400 });
  await request("users/me/password", { token: authUser.token, method: "PATCH", data: { oldPassword: pass, newPassword: pass }, status: 400 });
  const otherSession = await login(authUser.username, pass);
  const changed = await request("users/me/password", { token: authUser.token, method: "PATCH", data: { oldPassword: pass, newPassword: "Newpass@123" } });
  assert(changed.token);
  await request("auth/me", { token: authUser.token, status: 401 });
  await request("auth/me", { token: otherSession.token, status: 401 });
  const fresh = await login(authUser.username, "Newpass@123");
  await request("auth/logout", { token: fresh.token, method: "POST" });
  await request("auth/me", { token: fresh.token, status: 401 });
  for (const [method, route] of [
    ["GET", "auth/me"], ["PATCH", "users/me"], ["POST", "posts"], ["GET", "admin/users"],
    ["GET", "comments/mine"], ["POST", "friends/requests"], ["GET", "notifications"], ["POST", "files"],
  ]) await request(route, { method, status: 401 });
});

const userA = await newUser("ua");
const userB = await newUser("ub");

// ---------------------------------------------------------------------------
// COMM
// ---------------------------------------------------------------------------
let approvalCommunity;
let approvalSection;
let approvedPost;

await check("S-COMM-01/02/03/04/05", "社区审批加入、拒绝/通过、成员限制与移除", async () => {
  const communityInput = {
    name: "验收审批社区 " + runId, slug: "acc-" + runId, ownerId: momoLogin.user.id,
    description: "脚本验收临时社区", joinApprovalRequired: true, memberPostingOnly: true,
  };
  approvalCommunity = await request("communities", { token: adminLogin.token, data: communityInput });
  const detail = await request(`communities/${approvalCommunity.id}`, { token: momoLogin.token });
  assert(detail.sections.length >= 1);
  approvalSection = detail.sections[0];
  const joined = await request(`communities/${approvalCommunity.id}/join`, { token: userB.token, method: "POST", data: { reason: "申请加入" } });
  assert.equal(joined.membership.status, "PENDING");
  assert.equal(joined.joinRequest.status, "PENDING");
  const state = await request(`communities/${approvalCommunity.id}/me`, { token: userB.token });
  assert.equal(state.joinRequest.status, "PENDING");
  assert.equal(state.posting.allowed, false);
  await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "未审批标题", body: "未审批不能发" }, status: 403 });

  const pending = await request(`communities/${approvalCommunity.id}/join-requests?status=PENDING`, { token: momoLogin.token });
  const firstRequest = pending.items.find((item) => item.user.id === userB.user.id);
  assert(firstRequest);
  await request(`communities/${approvalCommunity.id}/join-requests/${firstRequest.id}/review`, {
    token: momoLogin.token, data: { status: "REJECTED", reason: "验收拒绝" },
  });
  await request(`communities/${approvalCommunity.id}/join-requests/${firstRequest.id}/review`, {
    token: momoLogin.token, data: { status: "APPROVED" }, status: 409,
  });
  const rejoin = await request(`communities/${approvalCommunity.id}/join`, { token: userB.token, method: "POST", data: {} });
  assert.equal(rejoin.joinRequest.status, "PENDING");
  await request(`communities/${approvalCommunity.id}/join-requests/${rejoin.joinRequest.id}/review`, {
    token: momoLogin.token, data: { status: "APPROVED" },
  });
  const approvedState = await request(`communities/${approvalCommunity.id}/me`, { token: userB.token });
  assert.equal(approvedState.membership.status, "APPROVED");
  assert.equal(approvedState.posting.allowed, true);

  approvedPost = await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "成员公开帖 " + runId, body: "成员帖子正文" },
  });
  assert.equal(approvedPost.status, "PUBLISHED");

  await request(`communities/${approvalCommunity.id}/members/${userB.user.id}`, {
    token: momoLogin.token, method: "PATCH", data: { postingRestricted: true, reason: "验收限制" },
  });
  const restricted = await request(`communities/${approvalCommunity.id}/me`, { token: userB.token });
  assert.equal(restricted.membership.postingRestricted, true);
  assert.equal(restricted.posting.allowed, false);
  await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "限制中标题", body: "限制中不能发" }, status: 403 });
  await request(`posts/${approvedPost.id}`, { token: userB.token, method: "PATCH", data: { body: "限制中不能改" }, status: 403 });

  await request(`communities/${approvalCommunity.id}/members/${userB.user.id}`, {
    token: momoLogin.token, method: "PATCH", data: { muted: true, postingRestricted: false, reason: "验收禁言" },
  });
  await request(`posts/${approvedPost.id}/comments`, { token: userB.token, data: { body: "禁言不能评论" }, status: 403 });
  await request(`communities/${approvalCommunity.id}/members/${userB.user.id}`, {
    token: momoLogin.token, method: "PATCH", data: { muted: false, reason: "解除禁言" },
  });
  await request(`communities/${approvalCommunity.id}/members/${userB.user.id}`, {
    token: momoLogin.token, method: "PATCH", data: { role: "ADMIN" }, status: 403,
  });
  const records = await request(`management/communities/${approvalCommunity.id}/records`, { token: momoLogin.token });
  assert(records.items.length > 0);

  await request(`communities/${approvalCommunity.id}/members/${userB.user.id}`, { token: momoLogin.token, method: "DELETE" });
  const leftState = await request(`communities/${approvalCommunity.id}/me`, { token: userB.token });
  assert.equal(leftState.membership.status, "LEFT");
  assert.equal((await request(`posts/${approvedPost.id}`, { token: momoLogin.token })).status, "PUBLISHED");
  const rejoinAgain = await request(`communities/${approvalCommunity.id}/join`, { token: userB.token, method: "POST", data: {} });
  assert.equal(rejoinAgain.joinRequest.status, "PENDING");
  await request(`communities/${approvalCommunity.id}/join-requests/${rejoinAgain.joinRequest.id}/review`, {
    token: momoLogin.token, data: { status: "APPROVED" },
  });
  assert.equal((await request(`communities/${approvalCommunity.id}/me`, { token: userB.token })).membership.status, "APPROVED");
});

await check("S-COMM-07/08", "分区创建、必填规则与停用", async () => {
  const section = await request(`communities/${approvalCommunity.id}/sections`, {
    token: momoLogin.token,
    data: { name: "规则分区 " + runId, description: "分区介绍", postingRules: { allowedTypes: ["NORMAL"], requiredFields: ["title"], guidelines: ["请填写正文"], reviewRequired: false } },
  });
  const detail = await request(`communities/${approvalCommunity.id}`, { token: momoLogin.token });
  const listed = detail.sections.find((item) => item.id === section.id);
  assert.equal(listed.description, "分区介绍");
  assert.deepEqual(listed.postingRules.guidelines, ["请填写正文"]);
  const missingTitle = await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: section.id, body: "只有正文缺少标题" }, status: 400 });
  assert.match(missingTitle.message, /请填写标题/);
  const wrongType = await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: section.id, title: "类型不允许", body: "正文", postType: "POLL", special: { topic: "规则投票", options: ["甲", "乙"] } },
    status: 400,
  });
  assert.match(wrongType.message, /该分区不允许发布此类帖子/);
  const created = await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: section.id, title: "满足标题必填", body: "正文" } });
  assert.equal(created.status, "PUBLISHED");
  await request(`sections/${section.id}`, { token: momoLogin.token, method: "PATCH", data: { status: "DISABLED" } });
  await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: section.id, title: "停用分区标题", body: "停用分区不能新发" }, status: 400 });
});

// ---------------------------------------------------------------------------
// POST / CMT
// ---------------------------------------------------------------------------
await check("S-POST-03..09", "帖子编辑/删除/权限/标签/我的帖子/检索", async () => {
  await request(`posts/${approvedPost.id}`, { token: userA.token, method: "PATCH", data: { body: "他人不能改" }, status: 403 });
  await request(`posts/${approvedPost.id}`, { token: userA.token, method: "DELETE", status: 403 });
  const edited = await request(`posts/${approvedPost.id}`, { token: userB.token, method: "PATCH", data: { title: "已编辑标题 " + runId } });
  assert.equal(edited.title, "已编辑标题 " + runId);
  const mine = await request("posts/mine?pageSize=50", { token: userB.token });
  assert(mine.items.some((item) => item.id === approvedPost.id));
  const mineDetail = await request(`posts/mine/${approvedPost.id}`, { token: userB.token });
  assert.equal(mineDetail.id, approvedPost.id);
  await request(`posts/mine/${approvedPost.id}`, { token: userA.token, status: 404 });
  const tag = await request("admin/tags", { token: adminLogin.token, data: { name: "验收标签 " + runId } });
  const tagged = await request(`posts/${approvedPost.id}`, { token: userB.token, method: "PATCH", data: { tagIds: [tag.id, tag.id] } });
  assert.equal(tagged.tags.length, 1);
  await request("admin/tags/" + tag.id, { token: adminLogin.token, method: "PATCH", data: { active: false } });
  await request(`posts/${approvedPost.id}`, { token: userB.token, method: "PATCH", data: { tagIds: [tag.id] } });
  assert((await request(`posts/${approvedPost.id}`, { token: userB.token })).tags.some((item) => item.id === tag.id));
  const search = await request("posts?keyword=" + encodeURIComponent("已编辑标题 " + runId), { token: userB.token });
  assert(search.items.some((item) => item.id === approvedPost.id));
  const empty = await request("posts?keyword=" + encodeURIComponent("不存在的关键词" + runId), { token: userB.token });
  assert.equal(empty.total, 0);
  await request(`posts/${approvedPost.id}`, { token: userB.token, method: "DELETE" });
  await request(`posts/${approvedPost.id}`, { token: userB.token, status: 404 });
  const mineAfterDelete = await request("posts/mine?pageSize=50", { token: userB.token });
  assert(!mineAfterDelete.items.some((item) => item.id === approvedPost.id));
  await request(`posts/${approvedPost.id}`, { token: userB.token, method: "PATCH", data: { body: "已删除不能改" }, status: 404 });
});

await check("S-CMT-01..06", "评论边界、纯附件、跨社区附件、回复编辑删除、整帖评分接口下线", async () => {
  // Fresh post for comments.
  const community2 = await request("communities", {
    token: adminLogin.token,
    data: { name: "验收互动社区 " + runId, slug: "cmt-" + runId, ownerId: momoLogin.user.id, joinApprovalRequired: false, memberPostingOnly: false },
  });
  await request(`communities/${community2.id}/join`, { token: userA.token, method: "POST", data: {} });
  await request(`communities/${community2.id}/join`, { token: userB.token, method: "POST", data: {} });
  const detail2 = await request(`communities/${community2.id}`, { token: userA.token });
  const section2 = detail2.sections[0];
  const post = await request("posts", { token: userA.token, data: { communityId: community2.id, sectionId: section2.id, title: "互动验收帖 " + runId, body: "互动验收正文" } });
  assert.equal(post.status, "PUBLISHED");

  await request(`posts/${post.id}/comments`, { token: userA.token, data: { body: "   ", fileIds: [] }, status: 400 });
  await request(`posts/${post.id}/comments`, { token: userA.token, data: { body: "a".repeat(4001) }, status: 400 });
  const longComment = await request(`posts/${post.id}/comments`, { token: userA.token, data: { body: "b".repeat(4000) } });
  assert.equal(longComment.body.length, 4000);

  // Upload a comment attachment in this community and use it in a pure-attachment comment.
  const uploaded = await uploadFile(userB.token, community2.id, fixtureImage, { purpose: "COMMENT" });
  const ready = await waitFile(userB.token, uploaded.id);
  assert.equal(ready.status, "READY");
  assert.equal(ready.reviewStatus, "PUBLISHED");
  const pure = await request(`posts/${post.id}/comments`, { token: userB.token, data: { body: "", fileIds: [ready.id] } });
  assert.equal(pure.attachments.length, 1);
  assert.equal(pure.attachments[0].id, ready.id);
  const secondUpload = await uploadFile(userB.token, community2.id, fixtureImage, { purpose: "COMMENT" });
  const secondReady = await waitFile(userB.token, secondUpload.id);
  const ordered = await request(`posts/${post.id}/comments`, { token: userB.token, data: { body: "两张图顺序", fileIds: [secondReady.id, ready.id] } });
  assert.deepEqual(ordered.attachments.map((item) => item.id), [secondReady.id, ready.id]);

  // Cross-community attachment must be rejected.
  const foreignUpload = await uploadFile(userB.token, approvalCommunity.id, fixtureImage, { purpose: "COMMENT" });
  const foreignFile = await waitFile(userB.token, foreignUpload.id);
  await request(`posts/${post.id}/comments`, { token: userB.token, data: { body: "", fileIds: [foreignFile.id] }, status: 400 });

  const parent = await request(`posts/${post.id}/comments`, { token: userA.token, data: { body: "一级评论" } });
  const reply = await request(`posts/${post.id}/comments`, { token: userB.token, data: { parentId: parent.id, body: "二级回复" } });
  assert.equal(reply.parentId, parent.id);
  await request(`posts/${post.id}/comments`, { token: userA.token, data: { parentId: reply.id, body: "不能回复二级" }, status: 400 });
  await request(`comments/${reply.id}`, { token: userA.token, method: "PATCH", data: { body: "他人不能改" }, status: 403 });
  const editedReply = await request(`comments/${reply.id}`, { token: userB.token, method: "PATCH", data: { body: "已编辑回复" } });
  assert.equal(editedReply.body, "已编辑回复");
  const discussion = await request(`posts/${post.id}/discussion`, { token: userA.token });
  assert(discussion.items.some((item) => item.id === parent.id));
  const replies = await request(`posts/${post.id}/discussion?parentId=${parent.id}`, { token: userA.token });
  assert(replies.items.some((item) => item.id === reply.id));
  const commentsList = await request(`posts/${post.id}/comments`, { token: userA.token });
  assert(commentsList.items.some((item) => item.id === reply.id));
  await request(`comments/${reply.id}`, { token: userA.token, method: "DELETE", status: 403 });
  await request(`comments/${reply.id}`, { token: userB.token, method: "DELETE" });
  const mineComments = await request("comments/mine?pageSize=50", { token: userB.token });
  assert(mineComments.items.some((item) => item.id === reply.id && item.moderation.result === "DELETED"));
  const adminTarget = await request(`posts/${post.id}/comments`, { token: userA.token, data: { body: "管理员可删除评论" } });
  await request(`comments/${adminTarget.id}`, { token: momoLogin.token, method: "DELETE" });
  const commentsAfterAdminDelete = await request(`posts/${post.id}/comments`, { token: userA.token });
  assert(!commentsAfterAdminDelete.items.some((item) => item.id === adminTarget.id));
  const state = await request(`posts/${post.id}/interaction`, { token: userA.token });
  assert.equal(state.comments.create.allowed, true);
  assert.equal("rating" in state, false);
  await request(`posts/${post.id}/rating`, { token: userA.token, data: { score: 4 }, status: 404 });
  await request(`posts/${post.id}/rating/me`, { token: userA.token, status: 404 });

  const noComments = await request("posts", { token: userA.token, data: { communityId: community2.id, sectionId: section2.id, title: "关闭评论标题", body: "关闭评论", commentsEnabled: false } });
  await request(`posts/${noComments.id}/comments`, { token: userA.token, data: { body: "不能评论" }, status: 403 });
});

// ---------------------------------------------------------------------------
// MEDIA
// ---------------------------------------------------------------------------
await check("S-MEDIA-01/02/07/08", "上传校验、处理状态、云盘共享下载与删除失效", async () => {
  await uploadFile(userB.token, approvalCommunity.id, { bytes: Buffer.from("not an image"), mimeType: "image/png", name: "fake-" + runId + ".png" }, { purpose: "POST" }, 400);
  await uploadFile(userB.token, approvalCommunity.id, { bytes: Buffer.from("plain text"), mimeType: "text/plain", name: "fake-" + runId + ".txt" }, { purpose: "POST" }, 400);
  await uploadFile(userB.token, approvalCommunity.id, fixtureImage, { purpose: "POST", mimeType: "image/jpeg" }, 400);
  await uploadFile(userB.token, approvalCommunity.id, { bytes: Buffer.alloc(0), mimeType: "image/png", name: "empty-" + runId + ".png" }, { purpose: "POST" }, 400);

  const bigPath = path.join(tmpdir(), `perfectly-big-${runId}.png`);
  await rm(bigPath, { force: true });
  await (await open(bigPath, "w")).close();
  await truncate(bigPath, 200 * 1024 * 1024 + 1);
  try {
    let status;
    const form = new FormData();
    form.set("file", await openAsBlob(bigPath, { type: "image/png" }), "big-" + runId + ".png");
    form.set("communityId", String(approvalCommunity.id));
    form.set("purpose", "POST");
    const response = await fetch(`${apiBase}/files`, { method: "POST", headers: { Authorization: `Bearer ${userB.token}` }, body: form });
    status = response.status;
    const payload = await response.text();
    assert.equal(status, 413, `expected 413 for >200 MiB, got ${status} ${payload}`);
    assert.match(payload, /too large|超过.*200 MiB/i);
  } finally {
    await rm(bigPath, { force: true });
  }

  // Shared cloud file: non-member/guest rejected, member uploads, lists and downloads.
  await uploadFile(userA.token, approvalCommunity.id, fixtureImage, { purpose: "CLOUD" }, 403);
  const cloud = await uploadFile(userB.token, approvalCommunity.id, fixtureImage, { purpose: "CLOUD" });
  const sharedDriveFile = await waitFile(userB.token, cloud.id);
  assert.equal(sharedDriveFile.status, "READY");
  assert.equal(sharedDriveFile.reviewStatus, "PUBLISHED");
  const guestListStatus = (await fetch(`${apiBase}/files?communityId=${approvalCommunity.id}`)).status;
  assert(guestListStatus === 401 || guestListStatus === 403, `expected guest cloud list 401/403, got ${guestListStatus}`);
  const guestDownload = await fetch(`${base.replace(/\/$/, "")}${sharedDriveFile.downloadUrl}`);
  assert(guestDownload.status >= 400, `expected guest cloud download rejected, got ${guestDownload.status}`);
  const list = await request(`files?communityId=${approvalCommunity.id}`, { token: userB.token });
  assert(list.items.some((item) => item.id === sharedDriveFile.id));
  const download = await fetch(`${base.replace(/\/$/, "")}${sharedDriveFile.downloadUrl}`, {
    headers: { Authorization: `Bearer ${userB.token}` },
  });
  assert.equal(download.status, 200);
  assert.match(download.headers.get("content-type") ?? "", /^image\/png/);

  const referenced = await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "引用云盘文件", body: "引用云盘文件", fileIds: [sharedDriveFile.id] },
  });
  assert.equal(referenced.attachments[0].id, sharedDriveFile.id);
  const deleteCommunity = await request("communities", {
    token: adminLogin.token,
    data: { name: "文件权限社区 " + runId, slug: "del-" + runId, ownerId: momoLogin.user.id, joinApprovalRequired: false, memberPostingOnly: false },
  });
  await request(`communities/${deleteCommunity.id}/join`, { token: userA.token, method: "POST", data: {} });
  await request(`communities/${deleteCommunity.id}/join`, { token: userB.token, method: "POST", data: {} });
  const memberFileUpload = await uploadFile(userB.token, deleteCommunity.id, fixtureImage, { purpose: "CLOUD" });
  const memberFile = await waitFile(userB.token, memberFileUpload.id);
  const deleteDenied = await request(`files/${memberFile.id}`, { token: userA.token, method: "DELETE", status: 403 });
  assert.match(deleteDenied.message, /只有社区管理员可以执行此操作/);
  await request(`files/${memberFile.id}`, { token: userB.token, method: "DELETE" });
  await request(`files/${sharedDriveFile.id}`, { token: userB.token, method: "DELETE" });
  const afterDelete = await request(`posts/${referenced.id}`, { token: userB.token });
  assert.equal(afterDelete.attachments[0].available, false);
  assert.equal(afterDelete.attachments[0].url, null);
  const downloadAfter = await fetch(`${base.replace(/\/$/, "")}${sharedDriveFile.downloadUrl}`, {
    headers: { Authorization: `Bearer ${userB.token}` },
  });
  assert(downloadAfter.status >= 400);
  const listAfter = await request(`files?communityId=${approvalCommunity.id}`, { token: userB.token });
  assert(!listAfter.items.some((item) => item.id === sharedDriveFile.id));
});

await check("S-MEDIA-05", "涂鸦复用、复制为独立文件与权限校验", async () => {
  const uploaded = await uploadFile(userB.token, approvalCommunity.id, fixtureImage, { purpose: "POST", doodle: "true", reusable: "true" });
  const doodleFile = await waitFile(userB.token, uploaded.id);
  assert.equal(doodleFile.status, "READY");
  const posted = await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "公开涂鸦", body: "公开涂鸦", fileIds: [doodleFile.id] },
  });
  assert.equal(posted.attachments.some((item) => item.id === doodleFile.id), true);
  const reusable = await request(`files/reusable-doodles?communityId=${approvalCommunity.id}&pageSize=100`, { token: userB.token });
  assert(reusable.items.some((item) => item.id === doodleFile.id));
  const copied = await request(`files/${doodleFile.id}/copy-doodle`, { token: userB.token, method: "POST" });
  assert.notEqual(copied.id, doodleFile.id);
  assert.equal(copied.kind, "IMAGE");
  assert.equal(copied.doodle, true);
  const plain = await uploadFile(userB.token, approvalCommunity.id, fixtureImage, { purpose: "POST" });
  const plainFile = await waitFile(userB.token, plain.id);
  await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "普通图片非涂鸦", body: "普通图片非涂鸦", fileIds: [plainFile.id] },
  });
  await request(`files/${plainFile.id}/copy-doodle`, { token: userB.token, method: "POST", status: 403 });
});

await check("S-MEDIA-04", "音频时长探测与就绪状态", async () => {
  const wav = path.join(tmpdir(), `perfectly-audio-${runId}.wav`);
  const made = spawnSync("ffmpeg", ["-y", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=8000:cl=mono", "-t", "5", "-c:a", "pcm_s16le", wav], { timeout: 30_000 });
  try {
    assert.equal(made.error, undefined, `ffmpeg failed to start: ${made.error?.message}`);
    assert.equal(made.status, 0, "ffmpeg must generate the 5s audio fixture");
    const uploaded = await uploadFile(userB.token, approvalCommunity.id, wav, { purpose: "POST", mimeType: "audio/wav" });
    const outcome = await waitFile(userB.token, uploaded.id, 30_000);
    assert.equal(outcome.status, "READY");
    assert(typeof outcome.duration === "number" && outcome.duration >= 4.5, `expected duration ~5s, got ${outcome.duration}`);
  } finally {
    await rm(wav, { force: true });
  }
});

// ---------------------------------------------------------------------------
// SOCIAL
// ---------------------------------------------------------------------------
await check("S-SOC-01..04", "好友申请/处理/解除与通知已读、跨账号隔离", async () => {
  const profile = await request(`social/profiles/${userB.user.id}`, { token: userA.token });
  assert.equal(profile.user.id, userB.user.id);
  assert.deepEqual(Object.keys(profile.user).sort(), ["avatarUrl", "displayName", "id", "username"]);
  const lookup = await request(`social/profiles/lookup?username=${userB.username}`, { token: userA.token });
  assert.equal(lookup.user.id, userB.user.id);
  assert.deepEqual(Object.keys(lookup.user).sort(), ["avatarUrl", "displayName", "id", "username"]);
  await request("friends/requests", { token: userA.token, data: { userId: userA.user.id }, status: 400 });
  const sent = await request("friends/requests", { token: userA.token, data: { userId: userB.user.id } });
  assert.equal(sent.status, "PENDING");
  const duplicateRequest = await request("friends/requests", { token: userA.token, data: { userId: userB.user.id } });
  assert.equal(duplicateRequest.id, sent.id);
  const incoming = await request("friends/requests?direction=incoming", { token: userB.token });
  assert(incoming.items.some((item) => item.id === sent.id));
  await request(`friends/requests/${sent.id}/review`, { token: userA.token, data: { status: "APPROVED" }, status: 403 });
  const approved = await request(`friends/requests/${sent.id}/review`, { token: userB.token, data: { status: "APPROVED" } });
  assert.equal(approved.status, "APPROVED");
  await request(`friends/requests/${sent.id}/review`, { token: userB.token, data: { status: "APPROVED" }, status: 409 });
  const friends = await request("friends", { token: userA.token });
  assert(friends.items.some((item) => item.id === sent.id));

  const notifications = await request("notifications?pageSize=50", { token: userB.token });
  assert(notifications.unread >= 1);
  const one = notifications.items[0];
  await request(`notifications/${one.id}`, { token: userA.token, status: 404 });
  const read = await request(`notifications/${one.id}/read`, { token: userB.token, method: "PATCH" });
  assert.equal(read.updated, 1);
  const readAll = await request("notifications/read-all", { token: userB.token, method: "PATCH" });
  assert(readAll.updated >= 1);
  const afterRead = await request("notifications?pageSize=5", { token: userB.token });
  assert.equal(afterRead.unread, 0);
  await request(`friends/${sent.id}`, { token: userA.token, method: "DELETE" });
  const afterRemove = await request("friends", { token: userA.token });
  assert(!afterRemove.items.some((item) => item.id === sent.id));

  const second = await request("friends/requests", { token: userA.token, data: { userId: userB.user.id } });
  const rejected = await request(`friends/requests/${second.id}/review`, { token: userB.token, data: { status: "REJECTED" } });
  assert.equal(rejected.status, "REJECTED");
});

// ---------------------------------------------------------------------------
// CHANNEL
// ---------------------------------------------------------------------------
await check("S-CHAN-01/02/03", "频道分组与创建/准入、文字消息发送编辑与管理员移除", async () => {
  const group = await request(`communities/${approvalCommunity.id}/channel-groups`, {
    token: momoLogin.token, data: { name: "验收分组 " + runId },
  });
  const channel = await request(`communities/${approvalCommunity.id}/channels`, {
    token: momoLogin.token, data: { groupId: group.id, name: "验收文字频道 " + runId, description: "脚本验收", kind: "TEXT", memberOnly: false },
  });
  assert.equal(channel.kind, "TEXT");
  const list = await request(`communities/${approvalCommunity.id}/channels`, { token: userB.token });
  assert(list.some((item) => item.id === channel.id));
  const privateChannel = await request(`communities/${approvalCommunity.id}/channels`, {
    token: momoLogin.token, data: { groupId: group.id, name: "私密频道 " + runId, kind: "TEXT", memberOnly: true },
  });
  const outsiderList = await request(`communities/${approvalCommunity.id}/channels`, { token: userA.token, status: 403 });
  assert.equal(outsiderList.data, null);
  const memberList = await request(`communities/${approvalCommunity.id}/channels`, { token: userB.token });
  assert(memberList.some((item) => item.id === privateChannel.id));
  await request(`communities/${approvalCommunity.id}/channels/${privateChannel.id}/ticket`, { token: userA.token, method: "POST", status: 403 });
  await request(`communities/${approvalCommunity.id}/channels`, { token: userA.token, data: { groupId: group.id, name: "非管理员创建 " + runId }, status: 403 });
  await request(`communities/${approvalCommunity.id}/channels/${channel.id}`, { token: userA.token, method: "PATCH", data: { name: "非管理员修改" }, status: 403 });
  await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages`, { token: userB.token, data: {}, status: 400 });
  const sent = await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages`, { token: userB.token, data: { body: "验收频道消息 " + runId } });
  assert.equal(sent.body, "验收频道消息 " + runId);
  const edited = await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages/${sent.id}`, { token: userB.token, method: "PATCH", data: { body: "已编辑频道消息" } });
  assert.equal(edited.body, "已编辑频道消息");
  const history = await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages?pageSize=30`, { token: userB.token });
  assert(history.items.some((item) => item.id === sent.id));
  await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages`, { token: userA.token, data: { body: "非成员禁止发送" }, status: 403 });
  await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages/${sent.id}/remove`, {
    token: momoLogin.token, data: { reason: "验收移除" },
  });
  const afterRemove = await request(`communities/${approvalCommunity.id}/channels/${channel.id}/messages?pageSize=30`, { token: userB.token });
  assert(!afterRemove.items.some((item) => item.id === sent.id));
  await request(`communities/${approvalCommunity.id}/channels/${channel.id}`, { token: momoLogin.token, method: "PATCH", data: { active: false } });
  const closedList = await request(`communities/${approvalCommunity.id}/channels`, { token: userB.token });
  assert(!closedList.some((item) => item.id === channel.id));
  const directory = await request(`communities/${approvalCommunity.id}/channel-directory`, { token: momoLogin.token });
  assert.equal(directory.canManage, true);
  assert(directory.items.some((item) => item.id === channel.id));
  const memberDirectory = await request(`communities/${approvalCommunity.id}/channel-directory`, { token: userB.token });
  assert.equal(memberDirectory.canManage, false);
});

// ---------------------------------------------------------------------------
// CUSTOM
// ---------------------------------------------------------------------------
await check("S-CUST-01..06", "主题、自定义字段约束、资料卡与排行榜", async () => {
  const theme = await request(`communities/${approvalCommunity.id}/theme`, { token: userB.token });
  assert.match(theme.accentColor, /^#[0-9a-fA-F]{6}$/);
  await request(`communities/${approvalCommunity.id}/theme`, { token: userB.token, method: "PUT", data: { accentColor: "#123456" }, status: 403 });
  const preview = await request(`communities/${approvalCommunity.id}/theme/preview`, { token: momoLogin.token, method: "POST", data: { accentColor: "#abcdef", mode: "DARK" } });
  assert.equal(preview.accentColor, "#abcdef");
  assert.equal((await request(`communities/${approvalCommunity.id}/theme`, { token: userB.token })).accentColor, theme.accentColor);
  await request(`communities/${approvalCommunity.id}/theme`, { token: momoLogin.token, method: "PUT", data: { accentColor: "#123456", mode: "DARK" } });
  assert.equal((await request(`communities/${approvalCommunity.id}/theme`, { token: userB.token })).accentColor, "#123456");
  await request(`communities/${approvalCommunity.id}/theme`, { token: momoLogin.token, method: "DELETE" });
  assert.equal((await request(`communities/${approvalCommunity.id}/theme`, { token: userB.token })).accentColor.toUpperCase(), "#31704A");

  await request(`communities/${approvalCommunity.id}/custom-fields`, { token: momoLogin.token, data: { name: "非法范围", key: "bad_" + runId, kind: "NUMBER", constraints: { min: 10, max: 1 } }, status: 400 });
  const numberField = await request(`communities/${approvalCommunity.id}/custom-fields`, {
    token: momoLogin.token, data: { name: "积分", key: "pts_" + runId, kind: "NUMBER", constraints: { min: 0, max: 100 }, memberEditable: true },
  });
  assert.equal(numberField.public, true);
  await request(`communities/${approvalCommunity.id}/custom-fields`, { token: momoLogin.token, data: { name: "重复", key: "pts_" + runId, kind: "NUMBER" }, status: 409 });
  await request(`communities/${approvalCommunity.id}/custom-fields/${numberField.id}`, { token: momoLogin.token, method: "PATCH", data: { kind: "TEXT" }, status: 400 });
  const textField = await request(`communities/${approvalCommunity.id}/custom-fields`, {
    token: momoLogin.token, data: { name: "备注", key: "note_" + runId, kind: "TEXT", constraints: { maxLength: 10 }, public: true, memberEditable: true },
  });
  await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}/fields`, { token: userB.token, method: "PUT", data: { values: [{ fieldId: numberField.id, value: 200 }] }, status: 400 });
  await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}/fields`, { token: userB.token, method: "PUT", data: { values: [{ fieldId: textField.id, value: "x".repeat(11) }] }, status: 400 });
  await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}/fields`, { token: userA.token, method: "PUT", data: { values: [{ fieldId: numberField.id, value: 5 }] }, status: 403 });
  await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}/fields`, { token: userB.token, method: "PUT", data: { values: [{ fieldId: numberField.id, value: 50 }] } });
  const profile = await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}/fields`, { token: userB.token });
  assert.equal(profile.fields.find((item) => item.id === numberField.id).value, 50);
  const publicProfile = await request(`communities/${approvalCommunity.id}/profiles/${userB.user.id}`, { token: userB.token });
  assert(publicProfile.fields.some((item) => item.id === numberField.id && item.value === 50));
  assert.equal(publicProfile.fields.find(({ id }) => id === textField.id)?.value, null);

  await request(`communities/${approvalCommunity.id}/leaderboards`, { token: momoLogin.token, data: { name: "非法榜单", fieldId: textField.id }, status: 400 });
  const board = await request(`communities/${approvalCommunity.id}/leaderboards`, {
    token: momoLogin.token, data: { name: "积分榜", description: "验收榜单", fieldId: numberField.id, direction: "DESC", limit: 10, public: true },
  });
  const boards = await request(`communities/${approvalCommunity.id}/leaderboards`, { token: userB.token });
  assert(boards.some((item) => item.id === board.id));
  const ranking = await request(`communities/${approvalCommunity.id}/leaderboards/${board.id}`, { token: userB.token });
  assert(ranking.items.some((item) => item.user.id === userB.user.id && item.value === 50));
  await request(`communities/${approvalCommunity.id}/leaderboards/${board.id}`, { token: momoLogin.token, method: "DELETE" });
  assert((await request(`communities/${approvalCommunity.id}/leaderboards`, { token: userB.token })).every((item) => item.id !== board.id));
  const communities = await request("communities?pageSize=100");
  const foreignCommunity = communities.items.find((item) => item.slug === "film-and-light");
  assert(foreignCommunity, "seed community film-and-light is required");
  await request(`communities/${foreignCommunity.id}/theme`, { token: momoLogin.token, method: "PUT", data: { accentColor: "#123456" }, status: 403 });
  await request(`communities/${foreignCommunity.id}/custom-fields`, { token: momoLogin.token, data: { name: "越权字段", key: "cross_" + runId, kind: "NUMBER" }, status: 403 });
  await request(`communities/${foreignCommunity.id}/leaderboards`, { token: momoLogin.token, data: { name: "越权榜单", fieldId: numberField.id }, status: 403 });
});

// ---------------------------------------------------------------------------
// CARD / DECORATION
// ---------------------------------------------------------------------------
await check("S-CARD-01..03/06", "旧卡片写接口退役 410、新装修草稿校验、发布、回滚与越权", async () => {
  const { classicDecoration } = await import("../packages/contracts/decoration-policy.cjs");
  const legacyPath = `communities/${approvalCommunity.id}/pages/home`;
  assert.equal(await request(legacyPath, { token: userB.token }), null);
  await request(`${legacyPath}/draft`, { token: userB.token, method: "PUT", data: { schema: {} }, status: 403 });
  await request(`${legacyPath}/draft`, { token: momoLogin.token, method: "PUT", data: { schema: {} }, status: 410 });
  await request(`${legacyPath}/publish`, { token: momoLogin.token, method: "POST", data: {}, status: 410 });
  await request(`${legacyPath}/rollback`, { token: momoLogin.token, method: "POST", data: {}, status: 410 });
  await request(`${legacyPath}/resources`, { token: userB.token, status: 403 });
  await request(`${legacyPath}/resources`, { token: momoLogin.token, status: 410 });

  const decoPath = `communities/${approvalCommunity.id}/decoration`;
  await request(`${decoPath}/draft`, { token: userB.token, status: 403 });
  let state = await request(`${decoPath}/draft`, { token: momoLogin.token });
  const rev = () => ({ expectedRevision: state.revision, baseVersionId: state.currentVersionId });
  const doc1 = classicDecoration();
  doc1.pages[0].name = "验收装修一 " + runId;
  await request(`${decoPath}/draft`, {
    token: momoLogin.token,
    method: "PUT",
    data: { ...rev(), document: { ...doc1, platform: {} } },
    status: 400,
  });
  state = await request(`${decoPath}/draft`, {
    token: momoLogin.token,
    method: "PUT",
    data: { ...rev(), document: doc1 },
  });
  state = await request(`${decoPath}/publish`, {
    token: momoLogin.token,
    method: "POST",
    data: { ...rev(), operationId: randomUUID(), changeSummary: "首次发布" },
  });
  const firstVersionId = state.currentVersionId;
  assert(firstVersionId);
  const public1 = await request(decoPath, { token: userB.token });
  assert.equal(public1.page.name, "验收装修一 " + runId);

  const doc2 = classicDecoration();
  doc2.pages[0].name = "验收装修二 " + runId;
  state = await request(`${decoPath}/draft`, {
    token: momoLogin.token,
    method: "PUT",
    data: { ...rev(), document: doc2 },
  });
  state = await request(`${decoPath}/publish`, {
    token: momoLogin.token,
    method: "POST",
    data: { ...rev(), operationId: randomUUID(), changeSummary: "第二版" },
  });
  assert(state.currentVersionId !== firstVersionId);
  await request(`${decoPath}/rollback`, {
    token: userB.token,
    method: "POST",
    data: { ...rev(), operationId: randomUUID(), targetVersionId: firstVersionId, changeSummary: "越权回滚" },
    status: 403,
  });
  state = await request(`${decoPath}/rollback`, {
    token: momoLogin.token,
    method: "POST",
    data: { ...rev(), operationId: randomUUID(), targetVersionId: firstVersionId, changeSummary: "回滚验收" },
  });
  assert.equal(state.current.sourceVersionId, firstVersionId);
  assert.equal((await request(decoPath, { token: userB.token })).page.name, "验收装修一 " + runId);
});

// ---------------------------------------------------------------------------
// HOOKS / MOD / ADMIN / PERM
// ---------------------------------------------------------------------------
await check("S-HOOK-01/02/03", "QuickJS 回调脚本校验、旧格式拒绝、启停、乐观锁与上限", async () => {
  const events = await request("hooks/events", { token: momoLogin.token });
  assert(Array.isArray(events) && events.length >= 18);
  // Legacy program without script or syntax error is rejected with 400.
  await request(`communities/${approvalCommunity.id}/hooks`, {
    token: momoLogin.token,
    data: { name: "旧格式回调", event: "AFTER_POST_PUBLISH", program: { when: [], actions: [{ type: "ANNOUNCE", text: "x" }] } },
    status: 400,
  });
  await request(`communities/${approvalCommunity.id}/hooks`, {
    token: momoLogin.token,
    data: { name: "非法语法回调", event: "AFTER_POST_PUBLISH", script: "if (*)" },
    status: 400,
  });
  await request(`communities/${approvalCommunity.id}/hooks`, {
    token: userB.token,
    data: { name: "越权回调", event: "AFTER_POST_PUBLISH", script: 'community.broadcast("no")' },
    status: 403,
  });
  const created = await request(`communities/${approvalCommunity.id}/hooks`, {
    token: momoLogin.token,
    data: { name: "验收回调 " + runId, event: "AFTER_POST_PUBLISH", script: 'community.broadcast("验收广播 ' + runId + '")' },
  });
  assert.equal(created.enabled, false);
  const enabled = await request(`hooks/${created.id}`, {
    token: momoLogin.token,
    method: "PATCH",
    data: { enabled: true, version: created.version },
  });
  assert.equal(enabled.enabled, true);
  await request(`hooks/${created.id}`, {
    token: momoLogin.token,
    method: "PATCH",
    data: { enabled: false, version: created.version },
    status: 409,
  });
  await request(`hooks/${created.id}?version=${enabled.version}`, {
    token: momoLogin.token,
    method: "DELETE",
    status: 409,
  });
  const stopped = await request(`hooks/${created.id}`, {
    token: momoLogin.token,
    method: "PATCH",
    data: { enabled: false, version: enabled.version },
  });
  assert.equal(stopped.enabled, false);
  const runs = await request(`hooks/${created.id}/runs`, { token: momoLogin.token });
  assert(Array.isArray(runs.items));
  await request(`hooks/${created.id}?version=${stopped.version}`, { token: momoLogin.token, method: "DELETE" });
  await request(`hooks/${created.id}?version=${stopped.version}`, { token: momoLogin.token, method: "DELETE", status: 404 });

  for (let index = 0; index < 8; index++) {
    const hook = await request(`communities/${approvalCommunity.id}/hooks`, {
      token: momoLogin.token,
      data: { name: `并发上限回调 ${index} ${runId}`, event: "AFTER_COMMENT", script: `community.broadcast("上限 ${index}")` },
    });
    await request(`hooks/${hook.id}`, { token: momoLogin.token, method: "PATCH", data: { enabled: true, version: hook.version } });
  }
  const hookList = await request(`communities/${approvalCommunity.id}/hooks`, { token: momoLogin.token });
  assert.equal(hookList.filter((hook) => hook.event === "AFTER_COMMENT" && hook.enabled && !hook.deletedAt).length, 8);
  const ninth = await request(`communities/${approvalCommunity.id}/hooks`, {
    token: momoLogin.token,
    data: { name: "第九个回调 " + runId, event: "AFTER_COMMENT", script: 'community.broadcast("第九个")' },
  });
  const limitConflict = await request(`hooks/${ninth.id}`, {
    token: momoLogin.token,
    method: "PATCH",
    data: { enabled: true, version: ninth.version },
    status: 409,
  });
  assert.match(limitConflict.message, /最多启用 8 个回调/);
});

await check("S-MOD-02", "敏感词 BLOCK 拦截、作用域与删除", async () => {
  const word = "禁词" + runId;
  await request(`sensitive-words?communityId=${approvalCommunity.id}`, { token: userB.token, data: { word, action: "BLOCK" }, status: 403 });
  await request("sensitive-words?communityId=0", { token: momoLogin.token, status: 403 });
  const platformWords = await request("sensitive-words?communityId=0", { token: adminLogin.token });
  assert(Array.isArray(platformWords));
  const created = await request(`sensitive-words?communityId=${approvalCommunity.id}`, { token: momoLogin.token, data: { word, action: "BLOCK", active: true } });
  assert.equal(created.action, "BLOCK");
  await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "含敏感词帖子", body: "包含" + word + "的帖子" }, status: 400 });
  const blockedHistory = await request(`communities/${approvalCommunity.id}/moderation/blocked?pageSize=20`, { token: momoLogin.token });
  assert(blockedHistory.items.some((item) => item.verdict === "BLOCK" && item.reason.includes("敏感词")));
  await request(`sensitive-words/${created.id}?communityId=${approvalCommunity.id}`, { token: momoLogin.token, method: "PATCH", data: { active: false } });
  const allowed = await request("posts", { token: userB.token, data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "放行敏感词帖子", body: "包含" + word + "的帖子" } });
  assert.equal(allowed.status, "PUBLISHED");
  await request(`sensitive-words/${created.id}?communityId=${approvalCommunity.id}`, { token: momoLogin.token, method: "DELETE" });
  const remaining = await request(`sensitive-words?communityId=${approvalCommunity.id}`, { token: momoLogin.token });
  assert(!remaining.some((item) => item.id === created.id));
});

await check("S-MOD-03/04/07", "AI 分流、审核队列与人工复核公开状态", async () => {
  const pending = await request("posts", {
    token: userB.token,
    data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "AI待审测试帖", body: "fixture-high-risk 验收待审内容" },
  });
  assert.equal(pending.status, "PENDING");
  await request(`posts/${pending.id}`, { token: userB.token, status: 404 });
  const queue = await request(`moderation?communityId=${approvalCommunity.id}&status=PENDING&targetType=POST`, { token: momoLogin.token });
  assert(queue.items.some((item) => item.targetId === pending.id && item.targetType === "POST"));
  const detail = await request(`moderation/${pending.id}?targetType=POST`, { token: momoLogin.token });
  assert.equal(detail.item.targetId, pending.id);
  const reviewed = await request(`moderation/${pending.id}/review`, {
    token: momoLogin.token, data: { targetType: "POST", verdict: "PASS", reason: "脚本验收人工通过" },
  });
  assert.equal(reviewed.success, true);
  assert.equal((await request(`posts/${pending.id}`, { token: userB.token })).status, "PUBLISHED");
  await request(`moderation/${pending.id}/review`, {
    token: userB.token, data: { targetType: "POST", verdict: "HIDE", reason: "作者无审核权限" }, status: 403,
  });
});

await check("S-ADMIN-03/04", "全局标签、统计权限与平台记录", async () => {
  const tag = await request("admin/tags", { token: adminLogin.token, data: { name: "全局标签 " + runId } });
  const patched = await request(`admin/tags/${tag.id}`, { token: adminLogin.token, method: "PATCH", data: { name: "全局标签改 " + runId } });
  assert.equal(patched.name, "全局标签改 " + runId);
  await request(`admin/tags/${tag.id}`, { token: adminLogin.token, method: "PATCH", data: { active: false } });
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() + 8 * 3600_000 - 86400_000).toISOString().slice(0, 10);
  const stats = await request(`admin/statistics?communityId=${approvalCommunity.id}&from=${yesterday}&to=${today}`, { token: momoLogin.token });
  assert(stats.totals.users >= 1);
  assert(stats.totals.posts >= 1);
  assert.equal(stats.timezone, "Asia/Shanghai");
  assert.equal(stats.trends.length, 2);
  assert(stats.trends.some((item) => item.date === today));
  assert(stats.communities.some((item) => item.id === approvalCommunity.id && item.posts >= 1));
  assert.equal(stats.totals.posts, stats.trends.reduce((sum, day) => sum + day.posts, 0));
  assert.equal(stats.totals.comments, stats.trends.reduce((sum, day) => sum + day.comments, 0));
  assert.equal(stats.totals.posts, stats.communities.reduce((sum, item) => sum + item.posts, 0));
  assert.equal(stats.totals.comments, stats.communities.reduce((sum, item) => sum + item.comments, 0));
  const oldDay = new Date(Date.now() - 367 * 86400_000 + 8 * 3600_000).toISOString().slice(0, 10);
  await request(`admin/statistics?communityId=${approvalCommunity.id}&from=${oldDay}&to=${today}`, { token: momoLogin.token, status: 400 });
  await request("admin/statistics", { token: userB.token, status: 403 });
  const platformRecords = await request("management/platform/records", { token: adminLogin.token });
  assert(platformRecords.items.length > 0);
  await request("management/platform/records", { token: momoLogin.token, status: 403 });
});

await check("S-PERM-01..08", "跨角色/跨社区越权矩阵", async () => {
  await request(`communities/${approvalCommunity.id}`, { token: userB.token, method: "PATCH", data: { name: "越权改社区" }, status: 403 });
  await request(`communities/${approvalCommunity.id}/sections`, { token: userB.token, data: { name: "越权分区" }, status: 403 });
  await request("admin/users", { token: momoLogin.token, status: 403 });
  await request("moderation", { token: userB.token, status: 403 });
  await request(`communities/${approvalCommunity.id}/moderation`, { token: userB.token, status: 403 });
  await request(`communities/${approvalCommunity.id}/moderation`, { token: userB.token, method: "PUT", data: { aiEnabled: false }, status: 403 });
  await request(`communities/${approvalCommunity.id}/hooks`, { token: userB.token, status: 403 });
  await request(`communities/${approvalCommunity.id}/pages/home/draft`, { token: userA.token, status: 403 });
  await request(`management/communities/${approvalCommunity.id}`, { token: userB.token, status: 403 });
  const anonymous = await request("communities");
  assert(anonymous.items.length > 0);
  await request(`posts/${approvedPost.id}/comments`, { token: undefined, data: { body: "游客评论" }, status: 404 });
  await request("posts/1/comments", { token: undefined, data: { body: "游客评论" }, status: 403 });
  await request("posts", { token: undefined, data: { communityId: approvalCommunity.id, sectionId: approvalSection.id, title: "游客标题", body: "游客发帖" }, status: 401 });
});

console.log(`\nScriptable acceptance checks passed: ${passed.length}`);
console.log(passed.map(({ id, description }) => `- ${id}: ${description}`).join("\n"));
