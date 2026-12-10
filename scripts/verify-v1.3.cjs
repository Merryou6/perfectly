// Cases create accounts, posts and rules. Never run against a real user's database.
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const base = process.env.PERFECTLY_LIVE_BASE;
const url = base && new URL(base);
if (process.env.PERFECTLY_LIVE_DISPOSABLE !== "yes" || !url || url.hostname !== "127.0.0.1" || url.protocol !== "http:") {
  throw new Error("Set PERFECTLY_LIVE_DISPOSABLE=yes and PERFECTLY_LIVE_BASE=http://127.0.0.1:<port> for an empty isolated DB.");
}
const site = url.origin;
const root = path.resolve(__dirname, "..");
const env = { ...process.env, PERFECTLY_LIVE_BASE: site, PERFECTLY_LIVE_ADMIN_BASE: site,
  PERFECTLY_LIVE_API: site + "/api/v1/" };
const entries = ["foundation-release", "admin-live", "alignment-live", "channels-live", "media-hooks-live",
  "activity-window-live", "customization-live", "card-bindings-live", "channel-history-live",
  "hook-visibility-live"].map((name) => `apps/web/tests/deployment/${name}.cjs`);
if (env.PERFECTLY_MODEL_FIXTURE === "1") entries.push("apps/server/tests/model-live-smoke.mjs");
// Loopback protects the HTTP address, not the API's configured database.
// The server advertises this only on explicitly opted-in isolated test databases.
async function verify() {
  const response = await fetch(new URL("/api/v1/health", site), {
    redirect: "error", signal: AbortSignal.timeout(5000), cache: "no-store",
  });
  const health = await response.json();
  if (!response.ok || health.code !== 0 || health.data?.service !== "perfectly-api" || health.data?.disposableAcceptanceDatabase !== true) {
    throw new Error("Refusing to write: the API did not verify an isolated perfectly_test_* database. See README.");
  }
  let passed = 0;
  for (const entry of entries) {
    console.log("\n=== " + entry);
    const result = spawnSync(process.execPath, [entry], { cwd: root, stdio: "inherit", env, timeout: 120_000 });
    if (result.status === 0) passed++;
    else console.error("FAILED:", entry, result.error?.message ?? result.signal ?? result.status);
  }
  console.log(`\nVerified scenario files: ${passed}/${entries.length}`);
  if (passed !== entries.length) process.exitCode = 1;
}
verify().catch((error) => { console.error(error.message); process.exitCode = 1; });
