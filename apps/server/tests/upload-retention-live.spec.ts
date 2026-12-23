import { ConfigService } from "@nestjs/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { access, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { PermissionService } from "../src/common/permissions/permission.service";
import type { AuthUser } from "../src/modules/auth/current-user.decorator";
import { FileService } from "../src/modules/file/file.service";
import { isDisposableAcceptanceDatabase } from "../src/modules/health/health.controller";
import { PrismaService } from "../src/prisma/prisma.service";

const optIn = process.env.PERFECTLY_MEDIA_RETENTION_LIVE === "yes";

test("real MySQL expiry removes an opted-in unreferenced draft and retains shared, legacy, and linked files", { skip: !optIn, timeout: 30_000 }, async () => {
  const { NODE_ENV, PERFECTLY_DISPOSABLE_DB, DATABASE_URL, UPLOAD_DRAFT_RETENTION_DAYS } = process.env;
  if (!isDisposableAcceptanceDatabase(NODE_ENV, PERFECTLY_DISPOSABLE_DB, DATABASE_URL) || UPLOAD_DRAFT_RETENTION_DAYS !== "7") {
    throw new Error("Use an isolated perfectly_test_* MySQL database and explicitly enable 7-day draft retention for this run.");
  }
  const directory = await mkdtemp(join(tmpdir(), "perfectly-retention-live-"));
  const config = new ConfigService({ DATABASE_URL, UPLOAD_DRAFT_RETENTION_DAYS, UPLOAD_DIR: directory });
  const prisma = new PrismaService(config);
  const fileService = new FileService(prisma, {
    assertCanAccessSharedFiles: async (user: AuthUser, communityId: number) => {
      assert.equal(await prisma.community.count({ where: { id: communityId, ownerId: user.sub } }), 1);
    },
  } as unknown as PermissionService, config, {} as never);
  let ownerId: number | undefined;
  let communityId: number | undefined;
  try {
    await prisma.$connect();
    const now = new Date();
    assert.equal(await prisma.driveFile.count({ where: { draftExpiresAt: { lte: now } } }), 0,
      "refusing to exercise a global sweep on a test database with pre-existing expired drafts");
    const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
    const owner = await prisma.user.create({
      data: { username: `ttl-${suffix}`, displayName: "Temporary expiry test", passwordHash: "unused_test_account" },
    });
    ownerId = owner.id;
    const community = await prisma.community.create({ data: {
      name: "Temporary expiry fixtures", slug: `retention-${suffix}`, ownerId,
      sections: { create: { name: "Expiry tests" } },
    }, include: { sections: true } });
    communityId = community.id;
    const user: AuthUser = { sub: owner.id, username: owner.username, role: owner.role, sessionId: randomUUID() };
    const png = Buffer.from("89504e470d0a1a0a", "hex");
    const path = join(directory, "form-image");
    await writeFile(path, png, { mode: 0o600 });
    const upload = async (shared = false) => {
      const { file, lease } = await fileService.stage(user, community.id, shared,
        { path, size: png.byteLength, mimetype: "image/png", originalname: "test.png" },
        { doodle: false, reusable: false, reviewType: "FILE" });
      assert.ok(lease);
      const result = await fileService.completeUpload(file, lease, async () => ({
        status: "PUBLISHED", record: async (tx) => {
          await tx.moderationTarget.create({ data: { targetId: file.moderationId, authorId: owner.id,
            communityId: community.id, targetType: "FILE", status: "PASS", source: "RULE", hitRules: [] } });
        },
      }));
      assert.equal(result.status, "READY");
      assert.equal(await prisma.moderationTarget.count({ where: { targetId: file.moderationId, targetType: "FILE" } }), shared ? 1 : 0);
      const row = await prisma.driveFile.findUniqueOrThrow({ where: { id: file.id } });
      assert.equal(Boolean(row.draftExpiresAt), !shared);
      return row;
    };
    const draft = await upload();
    const linked = await upload();
    const legacy = await upload();
    const fresh = await upload();
    const shared = await upload(true);

    await prisma.$transaction(async (tx) => {
      await fileService.attachable(tx, [linked.id], community.id, owner.id);
      await tx.post.create({ data: { authorId: owner.id, communityId: community.id, sectionId: community.sections[0].id,
        body: "retention fixture", attachments: { create: { fileId: linked.id, displayOrder: 0 } } } });
    });
    assert.equal((await prisma.driveFile.findUniqueOrThrow({ where: { id: linked.id } })).draftExpiresAt, null);
    await prisma.driveFile.update({ where: { id: legacy.id }, data: { draftExpiresAt: null } });
    // An extra current reference check protects rows even if another process
    // imported legacy references without clearing the lifecycle field.
    await prisma.driveFile.updateMany({ where: { id: { in: [draft.id, linked.id] } }, data: { draftExpiresAt: new Date(+now - 1000) } });
    await fileService.expireDraftUploads(now);
    const expired = await prisma.driveFile.findUniqueOrThrow({ where: { id: draft.id } });
    assert.equal(expired.status, "DELETED");
    assert.equal(expired.reviewStatus, "DELETED");
    assert.equal(expired.draftExpiresAt, null);
    await assert.rejects(access(join(directory, expired.storageKey!)));
    for (const kept of [linked, legacy, fresh, shared]) {
      assert.equal((await prisma.driveFile.findUniqueOrThrow({ where: { id: kept.id } })).status, "READY");
      await access(join(directory, kept.storageKey!));
    }
    assert.equal(await prisma.moderationRecord.count({ where: {
      target: { targetId: draft.moderationId, targetType: "FILE" }, result: "DELETE",
    } }), 0);
  } finally {
    try {
      if (communityId !== undefined) await prisma.$transaction(async (tx) => {
        await tx.moderationRecord.deleteMany({ where: { target: { communityId } } });
        await tx.moderationTarget.deleteMany({ where: { communityId } });
        await tx.post.deleteMany({ where: { communityId } });
        await tx.driveFile.deleteMany({ where: { communityId } });
        await tx.community.deleteMany({ where: { id: communityId } });
      });
      if (ownerId !== undefined) await prisma.user.deleteMany({ where: { id: ownerId } });
    } finally {
      await prisma.$disconnect();
      await rm(directory, { recursive: true, force: true });
    }
  }
});
