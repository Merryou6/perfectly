import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { PermissionService } from "../../common/permissions/permission.service";
import { Prisma } from "../../generated/prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import type { AuthUser } from "../auth/current-user.decorator";
import { TagsController } from "./tags.controller";

const member: AuthUser = {
  sub: 12,
  username: "member",
  role: "USER",
  sessionId: "member-session",
};

const admin: AuthUser = {
  sub: 1,
  username: "admin",
  role: "ADMIN",
  sessionId: "admin-session",
};

interface TagRow {
  id: number;
  name: string;
  active: boolean;
}

function setup(initialTags: TagRow[] = []) {
  const store = new Map<string, TagRow>(initialTags.map((row) => [row.name, { ...row }]));
  let nextId = Math.max(0, ...initialTags.map((row) => row.id)) + 1;
  const auditLogs: Array<{ actorId: number; action: string; targetId: number }> = [];

  const tag = {
    findUnique: mock.fn(async ({ where }: { where: { name: string } }) => store.get(where.name) ?? null),
    findMany: mock.fn(async () => Array.from(store.values())),
    count: mock.fn(async () => store.size),
    create: mock.fn(async ({ data }: { data: { name: string; active?: boolean } }) => {
      const created: TagRow = { id: nextId++, name: data.name, active: data.active ?? true };
      store.set(created.name, created);
      return created;
    }),
    update: mock.fn(async ({ where, data }: { where: { id: number }; data: { name?: string; active?: boolean } }) => {
      const existing = Array.from(store.values()).find((item) => item.id === where.id);
      if (!existing) throw new Error("not found");
      store.delete(existing.name);
      const updated: TagRow = {
        id: existing.id,
        name: data.name ?? existing.name,
        active: data.active ?? existing.active,
      };
      store.set(updated.name, updated);
      return updated;
    }),
  };

  const auditLog = {
    create: mock.fn(async ({ data }: { data: { actorId: number; action: string; targetId: number } }) => {
      auditLogs.push(data);
      return data;
    }),
  };

  const tx = { tag, auditLog };
  const prisma = {
    tag,
    auditLog,
    $transaction: async (input: unknown) => {
      if (typeof input === "function") return (input as (client: typeof tx) => unknown)(tx);
      return Promise.all(input as Promise<unknown>[]);
    },
  } as unknown as PrismaService;

  const controller = new TagsController(prisma, new PermissionService(prisma));
  return { controller, tag, auditLog, auditLogs, store };
}

test("createCustom normalizes whitespace/newlines/tabs, creates active tag and logs CREATE_CUSTOM_TAG", async () => {
  const { controller, tag, auditLogs } = setup();

  const created = await controller.createCustom(member, { name: "  \n\t城市\r\n夜跑\t  ", active: false });

  assert.deepEqual(created, { id: 1, name: "城市 夜跑", active: true });
  assert.equal(tag.create.mock.callCount(), 1);
  assert.deepEqual(tag.create.mock.calls[0].arguments, [{ data: { name: "城市 夜跑", active: true } }]);
  assert.deepEqual(auditLogs, [{ actorId: member.sub, action: "CREATE_CUSTOM_TAG", targetId: 1 }]);
});

test("createCustom rejects empty, whitespace-only, missing, and >40-char names with 400", async () => {
  const { controller, tag, auditLogs } = setup();

  for (const dto of [{}, { name: "" }, { name: "   \t\r\n  " }]) {
    await assert.rejects(controller.createCustom(member, dto), (error: unknown) => {
      assert.ok(error instanceof BadRequestException);
      assert.match(error.message, /标签名称不能为空/);
      return true;
    });
  }

  await assert.rejects(controller.createCustom(member, { name: "标".repeat(41) }), (error: unknown) => {
    assert.ok(error instanceof BadRequestException);
    assert.match(error.message, /不能超过 40 个字符/);
    return true;
  });

  // Exactly 40 chars after trimming succeeds
  const maxValid = await controller.createCustom(member, { name: `  ${"标".repeat(40)}  ` });
  assert.equal(maxValid.name.length, 40);
  assert.equal(tag.create.mock.callCount(), 1);
  assert.equal(auditLogs.length, 1);
});

test("createCustom idempotently returns existing active tag without duplicating or logging", async () => {
  const existing: TagRow = { id: 7, name: "街巷", active: true };
  const { controller, tag, auditLogs } = setup([existing]);

  const result = await controller.createCustom(member, { name: " \t街巷\n " });

  assert.deepEqual(result, existing);
  assert.equal(tag.create.mock.callCount(), 0);
  assert.equal(auditLogs.length, 0);
});

test("createCustom rejects disabled existing tag with 400", async () => {
  const { controller, tag, auditLogs } = setup([{ id: 9, name: "旧城", active: false }]);

  await assert.rejects(controller.createCustom(member, { name: "旧城" }), (error: unknown) => {
    assert.ok(error instanceof BadRequestException);
    assert.match(error.message, /已被停用/);
    return true;
  });

  assert.equal(tag.create.mock.callCount(), 0);
  assert.equal(auditLogs.length, 0);
});

test("createCustom handles P2002 race condition for active and disabled concurrent tags", async () => {
  const p2002 = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
  });

  // Case 1: concurrent active tag created between findUnique and transaction
  {
    const concurrent: TagRow = { id: 42, name: "并发标签", active: true };
    let lookups = 0;
    const tag = {
      findUnique: mock.fn(async () => (++lookups === 1 ? null : concurrent)),
      create: mock.fn(async () => { throw p2002; }),
    };
    const tx = { tag, auditLog: { create: mock.fn() } };
    const prisma = {
      tag,
      $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    const controller = new TagsController(prisma, new PermissionService(prisma));

    const result = await controller.createCustom(member, { name: "并发标签" });
    assert.deepEqual(result, concurrent);
    assert.equal(tag.findUnique.mock.callCount(), 2);
  }

  // Case 2: concurrent tag is disabled -> 400
  {
    let lookups = 0;
    const tag = {
      findUnique: mock.fn(async () => (++lookups === 1 ? null : { id: 43, name: "停用并发", active: false })),
      create: mock.fn(async () => { throw p2002; }),
    };
    const tx = { tag, auditLog: { create: mock.fn() } };
    const prisma = {
      tag,
      $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    const controller = new TagsController(prisma, new PermissionService(prisma));

    await assert.rejects(controller.createCustom(member, { name: "停用并发" }), (error: unknown) => {
      assert.ok(error instanceof BadRequestException);
      assert.match(error.message, /已被停用/);
      return true;
    });
  }

  // Case 3: unexpected error is rethrown
  {
    const unexpected = new Error("db connection lost");
    const tag = {
      findUnique: mock.fn(async () => null),
      create: mock.fn(async () => { throw unexpected; }),
    };
    const tx = { tag, auditLog: { create: mock.fn() } };
    const prisma = {
      tag,
      $transaction: async (fn: (client: typeof tx) => unknown) => fn(tx),
    } as unknown as PrismaService;
    const controller = new TagsController(prisma, new PermissionService(prisma));

    await assert.rejects(controller.createCustom(member, { name: "异常标签" }), unexpected);
  }
});

test("admin/tags endpoints still enforce platform admin (403 for non-admin, allowed for ADMIN)", async () => {
  const { controller, auditLogs } = setup([{ id: 1, name: "步行", active: true }]);

  assert.throws(() => controller.all(member, {}), ForbiddenException);
  await assert.rejects(() => controller.create(member, { name: "管理员标签" }), ForbiddenException);
  await assert.rejects(() => controller.update(member, 1, { active: false }), ForbiddenException);

  const list = await controller.all(admin, {});
  assert.equal(list.total, 1);

  const created = await controller.create(admin, { name: "官方标签", active: true });
  assert.equal(created.name, "官方标签");
  const updated = await controller.update(admin, created.id, { active: false });
  assert.equal(updated.active, false);
  assert.deepEqual(auditLogs.map((entry) => entry.action), ["SAVE_TAG", "SAVE_TAG"]);
});
