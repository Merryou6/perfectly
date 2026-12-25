import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isAbsolute, relative, resolve } from "node:path";

const root = new URL("../", import.meta.url);
const repository = fileURLToPath(root);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const isText = (value) => typeof value === "string" && value.trim().length > 0;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const stages = Array.from({ length: 24 }, (_, index) => `FE-${String(index + 1).padStart(2, "0")}`);

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

function isEvidence(entry) {
  if (!isText(entry?.path) || !isText(entry.detail) || isAbsolute(entry.path)) return false;
  const file = resolve(repository, entry.path);
  const location = relative(repository, file);
  if (isAbsolute(location) || location.split(/[\\/]/)[0] === "..") return false;
  return statSync(file, { throwIfNoEntry: false })?.isFile() === true;
}

function checkReview(feature, stage, sourceHash, final) {
  const review = feature.architectureReview;
  requireCheck(review?.sourceSha256 === sourceHash, `${stage}: record the current architecture SHA-256 in architectureReview.`);
  for (const id of ["COMMON", `${stage}-A`, `${stage}-B`]) {
    const entry = review.checks?.[id];
    requireCheck(isText(entry?.basis) && isText(entry?.decision), `${stage}: ${id} requires source references and an implementation decision.`);
    if (!final) continue;
    requireCheck(["verified", "follow-up"].includes(entry.result), `${stage}: ${id} requires a verified or follow-up result.`);
    requireCheck(Array.isArray(entry.evidence) && entry.evidence.length > 0 && entry.evidence.every(isEvidence),
      `${stage}: ${id} requires evidence with an existing repository file and a specific detail.`);
    if (entry.result === "follow-up") {
      requireCheck(id !== "COMMON" && isText(entry.followUp), `${stage}: ${id} requires an assigned follow-up. COMMON must be verified.`);
    }
  }
}

function main(args) {
  const preflight = args[1];
  requireCheck(args.length === 0 || (args.length === 2 && args[0] === "--preflight" && stages.includes(preflight)),
    "Usage: node scripts/check-frontend-architecture.mjs [--preflight FE-01]");
  const state = JSON.parse(read("feature_list.json"));
  const { sourceDocx, sourceSha256, mirrorPath, guidePath, mirrorSha256 } = state.frontendArchitecture;
  const original = new URL(sourceDocx, root);
  if (existsSync(original)) {
    requireCheck(sha256(readFileSync(original)) === sourceSha256,
      "Architecture Word changed. Refresh the Markdown mirror and review affected stages against the new source.");
  }
  const mirror = read(mirrorPath);
  requireCheck(mirror.includes(sourceSha256) && sha256(mirror.replace(/\r\n/g, "\n")) === mirrorSha256,
    "Architecture Markdown differs from the recorded mirror. Refresh it from the source and update the recorded hashes.");
  const figures = [...mirror.matchAll(/\]\((architecture-v0\.6-figures\/image\d+\.png)\)/g)].map((match) => match[1]);
  requireCheck(new Set(figures).size === 15 && figures.every((path) => existsSync(new URL(path, new URL(mirrorPath, root)))),
    "The architecture mirror requires all 15 original figures.");
  const guide = read(guidePath);
  requireCheck(/^\| COMMON \|/m.test(guide), "The architecture guide is missing its common requirements.");
  const plan = read(state.planPath);
  requireCheck(plan.includes(`(${guidePath.split("/").at(-1)})`), "The frontend plan must link to its architecture guide.");
  const guideRows = guide.split("\n");
  for (const stage of stages) {
    const row = guideRows.find((line) => line.startsWith(`| ${stage} |`));
    requireCheck(row?.includes(`${stage}-A`) && row.includes(`${stage}-B`), `${stage}: missing architecture guide row.`);
    const feature = state.features.find(({ id }) => id === `frontend-${stage.toLowerCase()}`);
    requireCheck(feature, `${stage}: missing from feature_list.json.`);
    if (preflight === stage || ["in-progress", "done"].includes(feature.status)) {
      checkReview(feature, stage, sourceSha256, feature.status === "done");
    }
  }
  console.log(preflight ? `Architecture preflight passed for ${preflight}.` : "Frontend architecture references and completed-stage records passed.");
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
