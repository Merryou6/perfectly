import assert from "node:assert/strict";
import { test } from "node:test";
import type { ContentAttachment } from "@perfectly/contracts";
import { fromLiveCommunity, fromLivePost, mediaUrl, toLiveSearch, type LiveCommunityDetail, type LivePost } from "../../src/services/live-post-contract";

test("adapts search dates and tag IDs without passing mock keys to the backend", () => {
  assert.deepEqual(toLiveSearch({ keyword: "图片", tagIds: [3, 9], dateFrom: "2026-12-01", dateTo: "2026-12-10", communityId: 2 }), {
    keyword: "图片", communityId: 2, tags: "3,9", from: "2026-12-01", to: "2026-12-10",
  });
});

const attachment: ContentAttachment = {
  id: "fixture", kind: "IMAGE", mimeType: "image/png", name: "image.png", size: 100,
  url: "/api/v1/files/fixture/content", available: true,
};

test("maps persisted attachments and inactive tags separately from mock media", () => {
  const { liveAttachments, tags, attachments } = fromLivePost({
    id: 3, tags: [{ id: 1, name: "旧标签", active: false }], attachments: [attachment],
  } as LivePost);
  assert.deepEqual(liveAttachments, [attachment]);
  assert.equal(tags?.[0]?.status, "DISABLED");
  assert.equal(attachments, undefined);
});

test("uses the configured media origin but not unavailable or off-contract URLs", () => {
  assert.equal(mediaUrl("/api/v1", attachment), attachment.url);
  assert.equal(mediaUrl("https://api.example.test/api/v1/", attachment), "https://api.example.test/api/v1/files/fixture/content");
  assert.equal(mediaUrl("/api/v1", { ...attachment, available: false }), null);
  assert.equal(mediaUrl("/api/v1", { ...attachment, url: "//example.test/api/v1/files/test" }), null);
});

test("shows required fields according to the real community section", () => {
  const result = fromLiveCommunity({ sections: [{ postingRules: { requiredFields: ["title"] } }] } as LiveCommunityDetail);
  assert.equal(result.sections[0]?.postingRules?.requiresTitle, true);
  assert.equal(result.sections[0]?.postingRules?.requiresBody, false);
});
