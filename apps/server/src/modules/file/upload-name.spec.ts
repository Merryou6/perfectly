import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeUploadName } from "./upload-name";
test("preserves browser UTF-8 and Latin-1 filenames", () => {
  assert.equal(normalizeUploadName(Buffer.from("联调云盘.png").toString("latin1")), "联调云盘.png");
  assert.equal(normalizeUploadName("联调云盘.png"), "联调云盘.png");
  assert.equal(normalizeUploadName("café.png"), "café.png");
  assert.equal(normalizeUploadName("a\\b/c\u0000.png"), "c.png");
});
