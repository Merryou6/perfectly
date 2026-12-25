import { ConfigService } from "@nestjs/config";
import { ForbiddenException } from "@nestjs/common";
import assert from "node:assert/strict";
import { test } from "node:test";
import { PermissionService } from "../../common/permissions/permission.service";
import type { Prisma } from "../../generated/prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import { FileService } from "./file.service";

const member = { sub: 2, sessionId: "s", role: "USER", username: "demo" } as const;
const makeFiles = (prisma: object) => {
  const db = { ...prisma, community: { count: async ({where}: {where: Prisma.CommunityWhereInput}) => {
    assert.deepEqual(where, { AND: [{id: 1}, {members:{some:{userId:member.sub,status:"APPROVED"}}}] });
    return 1;
  } } } as unknown as PrismaService;
  return new FileService(db, new PermissionService(db), new ConfigService({}), {} as never);
};

test("reusableDoodles only queries published, visible, reusable doodles in the community", async () => {
  let capturedWhere: Prisma.DriveFileWhereInput | undefined;
  const files = makeFiles({
    driveFile: {
      findMany: async ({ where }: { where: Prisma.DriveFileWhereInput }) => {
        capturedWhere = where;
        return [];
      },
      count: async ({ where }: { where: Prisma.DriveFileWhereInput }) => {
        assert.deepEqual(where, capturedWhere);
        return 0;
      },
    },
    $transaction: async (operations: Promise<unknown>[]) => Promise.all(operations),
  });

  await assert.rejects(files.reusableDoodles(1, { page: 1, pageSize: 50 }), ForbiddenException);
  assert.equal(Boolean(capturedWhere), false);
  const result = await files.reusableDoodles(1, { page: 1, pageSize: 50 }, member);
  assert.deepEqual(result, { items: [], total: 0, page: 1, pageSize: 50 });
  assert.equal(capturedWhere?.communityId, 1);
  assert.equal(capturedWhere?.status, "READY");
  assert.equal(capturedWhere?.reviewStatus, "PUBLISHED");
  assert.equal(capturedWhere?.doodle, true);
  assert.equal(capturedWhere?.reusable, true);
  assert.ok(Array.isArray(capturedWhere?.OR) && capturedWhere.OR.length === 3);
});

test("duplicateDoodle rejects a public doodle that did not opt into reuse", async () => {
  const files = makeFiles({
    driveFile: {
      findFirst: async () => ({
        id: "f9b0029a-3e5b-4bb9-be91-2782e01bece1",
        communityId: 1,
        status: "READY",
        reviewStatus: "PUBLISHED",
        doodle: true,
        reusable: false,
      }),
    },
  });

  await assert.rejects(
    () => files.duplicateDoodle({ sub: 2, sessionId: "s", role: "USER", username: "demo" }, "f9b0029a-3e5b-4bb9-be91-2782e01bece1"),
    ForbiddenException,
  );
});
