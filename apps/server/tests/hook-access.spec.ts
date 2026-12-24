import assert from "node:assert/strict";
import { test } from "node:test";
import { ServiceUnavailableException } from "@nestjs/common";
import type { PermissionService } from "../src/common/permissions/permission.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import { ConfigService } from "@nestjs/config";
import { AiService } from "../src/modules/ai/ai.service";
import type { PresenceService } from "../src/modules/hooks/presence.service";
import { HookService } from "../src/modules/hooks/hook.service";

function setup() {
  const prisma = {
    eventHook: { findMany: async () => [{ id: 1, version: 1, name: "访问政策", program: { format: "js-v1", script: "return false" } }] },
    eventHookRun: { create: async () => { throw new Error("测试日志不可用"); } },
    $transaction: async () => { throw new Error("测试存储错误"); },
  };
  const hooks = new HookService(prisma as unknown as PrismaService, {} as PermissionService, {} as AiService, {} as PresenceService);
  return { hooks, prisma };
}
test("查看权限事务及日志同时失败时阻止前置，后置不影响业务", async () => {
  const { hooks } = setup();
  assert.equal(await hooks.dispatch(1, "AFTER_POST_VIEW"), null);
  assert.match((await hooks.dispatch(1, "BEFORE_POST_VIEW"))!, /社区规则执行失败/);
});
test("查看权限存储不可用时不放行", async () => {
  const { hooks, prisma } = setup();
  prisma.eventHook.findMany = async () => { throw new Error("测试存储不可用"); };
  await assert.rejects(hooks.dispatch(1, "BEFORE_POST_VIEW"), ServiceUnavailableException);
});

test("生成协议仅提供事件和字段定义，模型候选不自动保存或执行", async t => {
  const prisma = {
    customField: { findMany: async () => [{ key: "coins", kind: "NUMBER", hookEditable: true }] },
    auditLog: { create: async () => ({}) },
  };
  const permissions = { assertCanManageCommunity: async () => {} };
  const model = new AiService(new ConfigService({ AI_BASE_URL: "https://example.invalid/v1", AI_HOOKS_MODEL: "fixture-hooks" }));
  const hooks = new HookService(prisma as unknown as PrismaService, permissions as unknown as PermissionService, model, {} as PresenceService);
  const member = { sub: 5, username: "owner", sessionId: "session", role: "USER" as const };
  const script = "user.fields.coins += 5";
  const send = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const { model, messages } = JSON.parse(String(init.body));
    const { request, event, fields } = JSON.parse(messages[1].content);
    assert.equal(model, "fixture-hooks");
    assert.equal(event.event, "AFTER_POST_VIEW");
    assert.equal(fields[0].key, "coins");
    assert.equal("value" in fields[0], false);
    assert.equal("member" in event, false);
    if (request === "不可用") return new Response(null, { status: 503 });
    const candidate = { summary: "阅读奖励", unsupported: [], script: request === "错误" ? "if (*)" : script };
    return Response.json({ choices: [{ message: { content: JSON.stringify(candidate) } }] });
  });
  const generate = (prompt: string) => hooks.generate(member, 10, "AFTER_POST_VIEW", prompt);
  assert.equal((await generate("增加金币")).script, script);
  await assert.rejects(generate("错误"), ServiceUnavailableException);
  await assert.rejects(generate("不可用"), ServiceUnavailableException);
  assert.equal(send.mock.callCount(), 3);
});
