import assert from "node:assert/strict";
import { test } from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";
import type { PermissionService } from "../src/common/permissions/permission.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { AiService } from "../src/modules/ai/ai.service";
import type { AuthSessionEvents } from "../src/modules/auth/auth-session.events";
import { HookService } from "../src/modules/hooks/hook.service";

function setup() {
  const prisma = {
    community: { findUnique: async () => ({
      name: "测试社区", status: "NORMAL", ownerId: 4, memberPostingOnly: false,
      hooks: [{ id: 1, name: "访问政策", program: { when: [], actions: [{ type: "DENY", text: "仅限成员" }] } }],
    }) },
    eventHookRun: { create: async () => { throw new Error("测试：日志服务不可用"); } },
  };
  const hooks = new HookService(prisma as unknown as PrismaService, {} as PermissionService, {} as AiService,
    { on: () => {} } as unknown as AuthSessionEvents);
  return { hooks, prisma };
}

test("查看权限拒绝不依赖审计日志写入，也不会被非关键回调饱和跳过", async () => {
  const { hooks } = setup();
  Object.assign(hooks, { activeDispatches: 32 });
  assert.equal(await hooks.dispatch(1, "AFTER_POST_VIEW"), null);
  assert.equal(await hooks.dispatch(1, "BEFORE_POST_VIEW"), "仅限成员");
});

test("查看权限存储不可用时不放行", async () => {
  const { hooks, prisma } = setup();
  prisma.community.findUnique = async () => { throw new Error("测试：权限存储不可用"); };
  await assert.rejects(hooks.dispatch(1, "BEFORE_POST_VIEW"), ServiceUnavailableException);
});
