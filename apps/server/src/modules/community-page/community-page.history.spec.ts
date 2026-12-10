import assert from "node:assert/strict";
import { test } from "node:test";
import type { AuthUser } from "../auth/current-user.decorator";
import { CommunityPageService } from "./community-page.service";

test("unpublished AI versions cannot displace published rollback history", async () => {
  const timestamp = new Date("2026-12-01T00:00:00Z");
  const versions = Array.from({ length: 15 }, (_, index) => {
    const id = 15 - index;
    return {
      id, versionNo: id, status: id === 2 ? "PUBLISHED" : "ARCHIVED",
      changeSummary: "", modelProvider: null, modelName: null,
      createdBy: { id: 1, displayName: "manager" },
      createdAt: timestamp, publishedAt: id <= 2 ? timestamp : null,
    };
  });
  const prisma = {
    community: { findUnique: async () => ({ name: "QA", description: "" }) },
    communityPage: {
      async findUnique({ select }: { select: { versions: { where: { publishedAt: null }; take: number } } }) {
        assert.deepEqual(select.versions.where, { publishedAt: null });
        return { id: 9, versions: versions.filter(({ publishedAt }) => publishedAt === null).slice(0, select.versions.take),
          currentVersion: { id: 2, versionNo: 2, publishedAt: timestamp } };
      },
    },
    communityPageVersion: {
      async findMany({ where, take }: { where: { pageId: number; publishedAt: { not: null } }; take: number }) {
        assert.deepEqual(where, { pageId: 9, publishedAt: { not: null } });
        return versions.filter(({ publishedAt }) => publishedAt !== null).slice(0, take);
      },
    },
  };
  const permissions = { assertCanManageCommunity: async () => undefined };
  const service = new CommunityPageService(prisma as never, permissions as never, {} as never, {} as never);
  const draft = await service.getDraftState(5, "home", { sub: 1 } as AuthUser);
  assert.equal(draft.published?.versionNo, 2);
  assert.equal(draft.versions.length, 14);
  assert.deepEqual(draft.versions.filter(({ publishedAt }) => publishedAt).map(({ id }) => id), [2, 1]);
  assert.equal(draft.versions.find(({ id }) => id === 15)?.publishedAt, null);
});
