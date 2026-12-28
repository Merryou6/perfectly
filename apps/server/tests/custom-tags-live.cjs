const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");

const base = process.env.PERFECTLY_LIVE_BASE && new URL(process.env.PERFECTLY_LIVE_BASE);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || base?.hostname !== "127.0.0.1" || base.protocol !== "http:") {
  throw new Error("Set PERFECTLY_LIVE_DISPOSABLE=yes and PERFECTLY_LIVE_BASE=http://127.0.0.1:<port>.");
}

async function api(path, { token, data, method = data ? "POST" : "GET", status } = {}) {
  const response = await fetch(new URL("/api/v1/" + path.replace(/^\//, ""), base), {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  const body = await response.json();
  if (status !== undefined) {
    assert.equal(response.status, status, `${method} ${path}: expected ${status}, got ${response.status} (${body.message})`);
    return body;
  }
  assert.equal(response.ok, true, `${method} ${path}: ${response.status} ${body.message}`);
  assert.equal(body.code, 0, `${method} ${path}: ${body.message}`);
  return body.data;
}

async function main() {
  const health = await api("health");
  assert.equal(health.service, "perfectly-api");
  assert.equal(health.disposableAcceptanceDatabase, true, "Refusing to write without isolated DB marker");

  const runId = randomBytes(4).toString("hex");
  const [admin, demo] = await Promise.all([
    api("auth/login", { data: { username: "admin", password: "demo12345" } }),
    api("auth/login", { data: { username: "demo", password: "demo12345" } }),
  ]);

  // 1. Guest rejected with 401
  await api("tags", { data: { name: "游客标签_" + runId }, status: 401 });

  // 2. Empty / whitespace / >40 chars rejected with 400
  await api("tags", { token: demo.token, data: { name: "  \t\r\n  " }, status: 400 });
  await api("tags", { token: demo.token, data: { name: "标".repeat(41) }, status: 400 });

  // 3. Normal member creates custom tag (normalizes tabs/newlines) and logs audit
  const tagName = `夜游实测 ${runId}`;
  const created = await api("tags", { token: demo.token, data: { name: `  \n\t夜游实测\r\n${runId}\t ` } });
  assert.equal(created.name, tagName);
  assert.equal(created.active, true);

  // 4. Duplicate name returns same tag idempotently
  const duplicate = await api("tags", { token: demo.token, data: { name: ` ${tagName} ` } });
  assert.equal(duplicate.id, created.id);
  assert.equal(duplicate.name, tagName);

  // 5. Public tag listing includes newly created tag
  const listed = await api(`tags?keyword=${encodeURIComponent(tagName)}`);
  assert(listed.items.some((item) => item.id === created.id && item.name === tagName));

  // 6. Platform audit records include CREATE_CUSTOM_TAG for this tag
  const records = await api("management/platform/records?pageSize=50", { token: admin.token });
  assert(
    records.items.some((item) => item.action === "CREATE_CUSTOM_TAG" && String(item.target ?? "").includes(String(created.id))),
    `Expected CREATE_CUSTOM_TAG audit record for tag #${created.id}, got: ${JSON.stringify(records.items.slice(0, 5))}`,
  );

  // 7. Disabled tag rejected with 400
  const disabledName = `停用标签_${runId}`;
  const adminTag = await api("admin/tags", { token: admin.token, data: { name: disabledName, active: false } });
  assert.equal(adminTag.active, false);
  const disabledError = await api("tags", { token: demo.token, data: { name: disabledName }, status: 400 });
  assert.match(disabledError.message, /停用/);

  // 8. Member publishes post with custom tag and searches by tag ID
  const communities = await api("communities?pageSize=50", { token: demo.token });
  const city = communities.items.find((item) => item.slug === "city-walk") ?? communities.items[0];
  const detail = await api(`communities/${city.id}`, { token: demo.token });
  const sections = Array.isArray(detail.sections) ? detail.sections : await api(`communities/${city.id}/sections`, { token: demo.token });
  const section = sections[0];
  const post = await api("posts", {
    token: demo.token,
    data: {
      communityId: city.id,
      sectionId: section.id,
      title: `自定义标签发帖_${runId}`,
      body: `验证自定义标签 ${tagName} 回读与检索`,
      tagIds: [created.id],
    },
  });
  assert(post.tags.some((item) => item.id === created.id && item.name === tagName));
  const fetched = await api(`posts/${post.id}`, { token: demo.token });
  assert(fetched.tags.some((item) => item.id === created.id && item.name === tagName));
  const searched = await api(`posts?tags=${created.id}&keyword=${encodeURIComponent(runId)}`, { token: demo.token });
  assert(searched.items.some((item) => item.id === post.id));

  console.log("G-01 PASS: custom tags live API, idempotency, disabled rejection, audit log, publish and tag search");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
