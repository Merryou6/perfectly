const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { setTimeout: pause } = require("node:timers/promises");

const base = process.env.PERFECTLY_LIVE_BASE && new URL(process.env.PERFECTLY_LIVE_BASE);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || base?.hostname !== "127.0.0.1" || base.protocol !== "http:") {
  throw new Error("Use a disposable local Perfectly instance.");
}

async function api(path, { token, data, method = data ? "POST" : "GET", status } = {}) {
  const response = await fetch(new URL("/api/v1" + path, base), {
    method, redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  const body = await response.json();
  if (status) assert.equal(response.status, status, path + ": " + body.message);
  else {
    assert(response.ok, path + ": " + body.message);
    assert.equal(body.code, 0, path + ": " + body.message);
  }
  return status ? body : body.data;
}

async function until(read) {
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const result = await read();
    if (result) return result;
    await pause(100);
  }
  assert.fail("Timed out waiting for the asynchronous hook");
}

async function main() {
  const health = await api("/health");
  assert.equal(health.service, "perfectly-api");
  assert.equal(health.disposableAcceptanceDatabase, true, "Refusing to write without the isolated database marker");

  const tag = randomBytes(5).toString("hex");
  const register = (role) => api("/auth/register", { data: { username: `release_${role}_${tag}`, password: "ReleaseFixture12!" } });
  const [admin, owner, member] = await Promise.all([
    api("/auth/login", { data: { username: "admin", password: "demo12345" } }), register("owner"), register("member"),
  ]);
  const { id: community, sections: [section] } = await api("/communities", {
    token: admin.token, data: { slug: "hook-visible-" + tag, name: "回调可见验收 " + tag, ownerId: owner.user.id, joinApprovalRequired: false },
  });
  const root = "/communities/" + community;
  await api(root + "/join", { token: member.token, data: {} });
  await api(root + "/moderation", { token: owner.token, method: "PUT", data: { aiEnabled: false } });

  const post = (body) => api("/posts", { token: owner.token, data: { communityId: community, sectionId: section.id, body } });
  const enable = async (event, discriminator, actions) => {
    const saved = await api(root + "/hooks", { token: owner.token, data: {
      name: `回调 ${discriminator.value} ${tag}`, event, program: { when: [discriminator], actions },
    } });
    await api("/hooks/" + saved.id, { token: owner.token, method: "PATCH", data: { enabled: true, version: saved.version } });
    return saved.id;
  };
  const readRuns = (id) => api(`/hooks/${id}/runs`, { token: owner.token }).then(({ items }) => items);
  const field = await api(root + "/custom-fields", { token: owner.token, data: {
    key: "points", name: "积分", kind: "NUMBER", memberEditable: false, adminEditable: true, hookEditable: true,
    defaultValue: 5, constraints: { max: 20 },
  } });
  const profilePath = root + `/profiles/${member.user.id}/fields`;
  const patchField = (data) => api(root + "/custom-fields/" + field.id, { token: owner.token, method: "PATCH", data });
  const savePoints = (value, token = member.token, status) => api(profilePath + "/" + field.id, {
    token, method: "PUT", data: { value }, status,
  });
  const mayEdit = async (token) => (await api(profilePath, { token })).fields.find(({ id }) => id === field.id).canEdit;
  assert.equal(await mayEdit(member.token), false);
  assert.equal(await mayEdit(owner.token), true);
  await savePoints(6, member.token, 403);
  await savePoints(6, owner.token);
  await savePoints(null, owner.token);
  const readPoints = () => api(root + `/profiles/${member.user.id}/fields`, { token: member.token })
    .then(({ fields }) => fields.find(({ id }) => id === field.id).value);
  const invokeMatchedPost = async (postRow, amount, announcement) => {
    const actions = [...(announcement ? [{ type: "ANNOUNCE", text: announcement }] : []), { type: "INCREMENT", fieldKey: "points", amount }];
    return enable("AFTER_POST_VIEW", { field: "post.id", op: "eq", value: postRow.id }, actions);
  };
  const pair = async (left, right, expected) => {
    const first = await post("独立回调甲");
    const second = await post("独立回调乙");
    const hookIds = [await invokeMatchedPost(first, left), await invokeMatchedPost(second, right)];
    await Promise.all([first, second].map(({ id }) => api("/posts/" + id, { token: member.token })));
    await until(async () => {
      const runs = await Promise.all(hookIds.map(readRuns));
      if (runs.some((items) => items.length === 0)) return false;
      for (const list of runs) assert.equal(list[0].success, true, JSON.stringify(list[0]));
      return true;
    });
    assert.equal(await readPoints(), expected);
  };
  assert.equal(await readPoints(), 5);
  await pair(3, 4, 12);
  await pair(2, 3, 17);
  const beyond = await post("上限与回滚");
  const announcement = "应一起回滚 " + tag;
  const beyondId = await invokeMatchedPost(beyond, 5, announcement);
  await api("/posts/" + beyond.id, { token: member.token });
  const failure = await until(async () => (await readRuns(beyondId))[0]);
  assert.equal(failure.success, false);
  assert.match(failure.info.error, /字段值超出定义/);
  assert.equal(await readPoints(), 17);
  assert(!(await api(root + "/announcements")).items.some(({ text }) => text === announcement));

  // An absolute profile edit can legitimately come before or after an
  // increment, but must not be lost to a read of the old default.
  await patchField({ memberEditable: true, adminEditable: false });
  assert.equal(await mayEdit(member.token), true);
  assert.equal(await mayEdit(owner.token), false);
  await savePoints(6, owner.token, 403);
  await savePoints(null);
  const mixed = await post("资料保存与自动计分");
  const mixedHook = await invokeMatchedPost(mixed, 2);
  await Promise.all([api("/posts/" + mixed.id, { token: member.token }), savePoints(9)]);
  assert.equal((await until(async () => (await readRuns(mixedHook))[0])).success, true);
  assert([9, 11].includes(await readPoints()));
  console.log("PASS distinct callbacks retain both increments on first insert and update; profile edits serialize; constraint failures roll back all actions");

  const revoked = await post("撤销自动计分权限");
  const revokedId = await invokeMatchedPost(revoked, 1);
  const beforeRevocation = await readPoints();
  await patchField({ hookEditable: false });
  await api("/posts/" + revoked.id, { token: member.token });
  const deniedRun = await until(async () => (await readRuns(revokedId))[0]);
  assert.equal(deniedRun.success, false);
  assert.match(deniedRun.info.error, /未获准/);
  assert.equal(await readPoints(), beforeRevocation);
  const disabled = await api("/hooks/" + revokedId, { token: owner.token, method: "PATCH", data: { enabled: false } });
  assert.equal(disabled.enabled, false);
  await api("/hooks/" + revokedId, { token: owner.token, method: "PATCH", data: { enabled: true }, status: 400 });
  console.log("PASS member, admin, and callback permissions are independent; revoked callbacks can still be disabled");

  const subject = await post("评论审核顺序");
  const comments = "/posts/" + subject.id + "/comments";
  const parent = await api(comments, { token: owner.token, data: { body: "一级评论" } });
  const word = "queued_" + tag;
  await api("/sensitive-words?communityId=" + community, { token: owner.token, data: { word, action: "PENDING" } });
  const reply = await api(comments, { token: member.token, data: { body: word, parentId: parent.id } });
  assert.equal(reply.status, "PENDING");
  const afterComment = await enable("AFTER_COMMENT", { field: "comment.id", op: "eq", value: reply.id }, [
    { type: "ANNOUNCE", text: "首次可见 " + tag },
  ]);
  const review = (id, targetType, verdict, status) => api(`/moderation/${id}/review`, {
    token: owner.token, data: { targetType, verdict, reason: "隔离验收" }, status,
  });
  const readReply = () => api(`/moderation/${reply.id}?targetType=COMMENT`, { token: owner.token });
  const notices = async () => (await api("/notifications?pageSize=100", { token: owner.token })).items
    .filter(({ kind, data }) => kind === "NEW_COMMENT" && data?.commentId === reply.id);

  await review(subject.id, "POST", "HIDE");
  assert.match((await review(reply.id, "COMMENT", "PASS", 409)).message, /先公开/);
  assert.equal((await readReply()).item.status, "PENDING");

  await review(subject.id, "POST", "PASS");
  await review(parent.id, "COMMENT", "HIDE");
  await review(reply.id, "COMMENT", "PASS", 409);
  assert.equal((await readReply()).item.status, "PENDING");
  assert.equal((await notices()).length, 0);
  assert.equal((await readRuns(afterComment)).length, 0);

  await review(parent.id, "COMMENT", "PASS");
  await review(reply.id, "COMMENT", "PASS");
  const discussion = await api(`/posts/${subject.id}/discussion?parentId=${parent.id}`);
  assert(discussion.items.some(({ id }) => id === reply.id));
  assert.equal((await notices()).length, 1);
  assert.equal((await until(async () => (await readRuns(afterComment))[0])).success, true);

  await review(reply.id, "COMMENT", "HIDE");
  await review(reply.id, "COMMENT", "PASS");
  assert.equal((await notices()).length, 1);
  assert.equal((await readRuns(afterComment)).length, 1);
  console.log("PASS comment approval waits for both ancestors, then emits its first notification and hook once");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
