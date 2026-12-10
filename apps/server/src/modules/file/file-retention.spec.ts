import { ConfigService } from "@nestjs/config";
import assert from "node:assert/strict";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PermissionService } from "../../common/permissions/permission.service";
import type { Prisma } from "../../generated/prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import { FileService } from "./file.service";

const fileId = "e51d56f2-94e2-4d95-830f-05257dd62894";
const storageKey = `${fileId}-cee5d7e9-497d-4f0d-9a63-f26f8a923df7`;
const now = new Date("2026-12-30T12:00:00Z");
const makeFiles = (prisma: object, config: Record<string, string> = {}) =>
  new FileService(prisma as PrismaService, {} as PermissionService, new ConfigService(config), {} as never);

test("draft cleanup requires explicit opt-in", async () => {
  const files = makeFiles({ driveFile: { findMany: () => assert.fail("expiry sweep must not read when opt-in is off") } });
  await files.expireDraftUploads(now);
});

test("sweep rechecks all references after locking, records expiry, then removes bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "perfectly-retention-test-"));
  const path = join(directory, storageKey);
  const calls: string[] = [];
  const file = { id: fileId, status: "READY", storageKey, communityId: 1, moderationId: 2 };
  const checkSelection = (where: Prisma.DriveFileWhereInput) => {
    assert.deepEqual(where.OR?.[0], {
      status: "READY", reviewStatus: "PUBLISHED", shared: false, draftExpiresAt: { lte: now },
      posts: { none: {} }, comments: { none: {} }, messages: { none: {} },
    });
  };
  const tx = {
    $queryRaw: async () => { calls.push("lock"); },
    driveFile: {
      findFirst: async ({ where }: { where: Prisma.DriveFileWhereInput }) => {
        if (where.copiedFromId === fileId) return null;
        assert.equal(calls.at(-1), "lock");
        checkSelection(where);
        calls.push("recheck");
        return file;
      },
      update: async ({ data }: { data: object }) => {
        assert.deepEqual(data, { status: "DELETED", reviewStatus: "DELETED" });
        await access(path); // no disk unlink before the transaction
        calls.push("mark");
      },
    },
    community: { findUnique: async () => ({ theme: null }) },
    moderationTarget: { findFirst: async () => ({ id: 3, status: "PASS", source: "AI" }), update: async () => {} },
    moderationRecord: { create: async () => { calls.push("audit"); } },
  };
  const files = makeFiles({
    driveFile: {
      findMany: async ({ where }: { where: Prisma.DriveFileWhereInput }) => { checkSelection(where); return [file]; },
      updateMany: async ({ data }: { data: object }) => {
        assert.deepEqual(data, { draftExpiresAt: null });
        await assert.rejects(access(path));
        calls.push("clear-expiry");
      },
    },
    $transaction: async (run: (client: unknown) => Promise<unknown>) => {
      const result = await run(tx);
      calls.push("committed");
      return result;
    },
  }, { UPLOAD_DIR: directory, UPLOAD_DRAFT_RETENTION_DAYS: "7" });
  try {
    await writeFile(path, "test");
    await files.expireDraftUploads(now);
    assert.deepEqual(calls, ["lock", "recheck", "mark", "audit", "committed", "clear-expiry"]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a new attachment locks the current file and only clears retention if still eligible", async () => {
  const files = makeFiles({});
  const row = { id: fileId, status: "READY", reviewStatus: "PUBLISHED", shared: false, uploaderId: 4 };
  let currentFileStatus = "DELETED";
  let cleared = 0;
  const tx = {
    driveFile: {
      findMany: async () => [row],
      updateMany: async () => { cleared++; },
    },
    $queryRaw: async (query: { sql: string; values: unknown[] }) => {
      assert.match(query.sql, /FOR UPDATE/);
      assert.deepEqual(query.values, [fileId, 1]);
      return [{ id: fileId, status: currentFileStatus, review_status: "PUBLISHED", shared: false, uploader_id: 4 }];
    },
  } as unknown as Prisma.TransactionClient;
  await assert.rejects(files.attachable(tx, [fileId], 1, 4), /附件未就绪/);
  assert.equal(cleared, 0);
  currentFileStatus = "READY";
  assert.deepEqual(await files.attachable(tx, [fileId], 1, 4), [row]);
  assert.equal(cleared, 1);
});
