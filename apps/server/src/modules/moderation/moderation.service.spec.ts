import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { PermissionService } from "../../common/permissions/permission.service";
import type { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, type AiService } from "../ai/ai.service";
import type { HookService } from "../hooks/hook.service";
import type { FileService } from "../file/file.service";
import { ModerationService } from "./moderation.service";
import type { ModerationMode, ModerationRule } from "@perfectly/contracts";

const ref = { targetType: "FILE", communityId: 7, sectionId: null, authorId: 3 } as const;
const audio = { path: "/unused.wav", name: "test.wav", mimeType: "audio/wav" };
const rule = { id: 1, word: "需要复核", action: "PENDING" };

function setup(transcript: () => string, words = [rule], mode: ModerationMode = "MODEL", modelRules: ModerationRule[] = [], matchedRuleIds?: string[]) {
  const prisma = {
    moderationPolicy: { findUnique: async () => ({ mode, modelRules, aiEnabled: mode === "MODEL", mediumRisk: "PENDING", onFailure: "PENDING" }) },
    sensitiveWord: { findMany: async () => words },
  } as unknown as PrismaService;
  const transcribe = mock.fn(transcript);
  const generate = mock.fn(async () => ({
    riskLevel: "LOW", labels: [], recommendation: "PASS", rationale: "测试模型返回", matchedRuleIds,
  }));
  const service = new ModerationService(prisma, {} as PermissionService, {
    metadata: () => ({ provider: "test", modelName: "test-review" }),
    transcribe,
    generate,
  } as unknown as AiService, {} as FileService, {} as HookService);
  return { service, transcribe, generate };
}

test("新帖与新评论直接创建审核目标，编辑仍复用已有审核目标", async () => {
  const { service } = setup(() => "", [], "PASS");
  const moderationTarget = { create: mock.fn(() => ({ id: 2 })), upsert: mock.fn(() => ({ id: 2 })) };
  const moderationRecord = { create: mock.fn() };
  const tx = { moderationTarget, moderationRecord } as unknown as Parameters<ModerationService["record"]>[0];
  for (const targetType of ["POST", "COMMENT"] as const) {
    const target = { ...ref, targetType, targetId: 12 };
    const decision = await service.evaluate(target, { body: "正常内容" });
    await service.record(tx, target, decision, "create");
    await service.record(tx, target, decision);
  }
  assert.equal(moderationTarget.create.mock.callCount(), 2);
  assert.equal(moderationTarget.upsert.mock.callCount(), 2);
  assert.equal(moderationRecord.create.mock.callCount(), 4);
});

test("固定人工和放行均优先查词库且跳过模型与语音转写", async () => {
  const manual = setup(() => "不应执行", [rule], "MANUAL");
  const pass = setup(() => "不应执行", [rule], "PASS");
  assert.equal((await manual.service.evaluate(ref, { body: "正常内容", audio })).verdict, "PENDING");
  assert.equal((await pass.service.evaluate(ref, { body: "正常内容", audio })).verdict, "PASS");
  assert.equal((await pass.service.evaluate(ref, { body: "需要复核", audio })).verdict, "PENDING");
  for (const entry of [manual, pass]) {
    assert.equal(entry.generate.mock.callCount(), 0);
    assert.equal(entry.transcribe.mock.callCount(), 0);
  }
});

test("仅拼接启用规则并记录命中时的规则文本，拒绝未知编号", async () => {
  const rules = [{ text: "停用规则", enabled: false }, { text: "启用规则", enabled: true }];
  const accepted = setup(() => "", [], "MODEL", rules, ["R2"]);
  const decision = await accepted.service.evaluate(ref, { body: "待审核正文" });
  assert.deepEqual(decision.ai?.matchedRules, [{ id: "R2", text: "启用规则" }]);
  const [, prompt, input] = accepted.generate.mock.calls[0].arguments as unknown[];
  assert.match(String(prompt), /"id":"R2","text":"启用规则"/);
  assert.doesNotMatch(String(prompt), /停用规则|待审核正文/);
  assert.deepEqual(input, { type: "FILE", body: "待审核正文", transcript: undefined });
  const rejected = setup(() => "", [], "MODEL", rules, ["R1"]);
  assert.equal((await rejected.service.evaluate(ref, { body: "待审核正文" })).ai?.status, "INVALID_OUTPUT");
});

test("转写中命中敏感词时转人工，不再调用风险模型", async () => {
  const { service, generate } = setup(() => "这段语音需要复核");
  const decision = await service.evaluate(ref, { title: "test.wav", audio });
  assert.equal(decision.verdict, "PENDING");
  assert.equal(decision.source, "RULE");
  assert.equal(generate.mock.callCount(), 0);
});

test("语音转写失败时记录失败原因并按社区策略分流", async () => {
  const { service, generate } = setup(() => { throw new AiRequestError("TIMEOUT", "语音转写超时"); });
  const decision = await service.evaluate(ref, { title: "test.wav", audio });
  assert.equal(decision.verdict, "PENDING");
  assert.equal(decision.ai?.status, "TIMEOUT");
  assert.equal(decision.ai?.failureReason, "语音转写超时");
  assert.equal(generate.mock.callCount(), 0);
});

test("文本已命中规则时跳过外部语音转写", async () => {
  const { service, transcribe } = setup(() => "不应执行");
  const decision = await service.evaluate(ref, { title: "需要复核.wav", audio });
  assert.equal(decision.verdict, "PENDING");
  assert.equal(transcribe.mock.callCount(), 0);
});

test("模型返回较长处置建议或判断理由时安全截断而不误判为 INVALID_OUTPUT", async () => {
  const prisma = {
    moderationPolicy: { findUnique: async () => ({ mode: "MODEL", modelRules: [], aiEnabled: true, lowRisk: "PASS", mediumRisk: "PENDING", onFailure: "PENDING" }) },
    sensitiveWord: { findMany: async () => [] },
  } as unknown as PrismaService;
  const service = new ModerationService(prisma, {} as PermissionService, {
    metadata: () => ({ provider: "deepseek", modelName: "deepseek-flash" }),
    transcribe: mock.fn(() => ""),
    generate: mock.fn(async () => ({
      riskLevel: "HIGH",
      labels: ["违法黑产", "诈骗引流"],
      recommendation: "立即拦截并删除该内容，冻结或限制发帖账号权限，移交人工复核并留存违法黑产线索备查",
      rationale: "理由".repeat(600),
      matchedRuleIds: [],
    })),
  } as unknown as AiService, {} as FileService, {} as HookService);
  const decision = await service.evaluate(ref, { body: "高风险测试正文" });
  assert.equal(decision.verdict, "PENDING");
  assert.equal(decision.ai?.status, "SUCCESS");
  assert.equal(decision.ai?.riskLevel, "HIGH");
  assert.equal(Array.from(decision.ai?.recommendation ?? "").length, 40);
  assert.equal(Array.from(decision.ai?.rationale ?? "").length, 1000);
});

test("活动文案同时进入文本规则和 AI 审核输入", async () => {
  const { service, generate } = setup(() => "");
  const post = { ...ref, targetType: "POST" } as const;
  assert.equal((await service.evaluate(post, { body: "正常正文", activityText: ["需要复核"] })).verdict, "PENDING");
  assert.equal(generate.mock.callCount(), 0);
  await service.evaluate(post, { body: "正常正文", activityText: ["活动选项"] });
  assert.deepEqual((generate.mock.calls[0].arguments as unknown[])[2], { type: "POST", body: "正常正文", activityText: ["活动选项"], transcript: undefined });
});

test("拦截历史展示 REVISE 并兼容未记录 action 的旧条目", async () => {
  const actorId = 3;
  const createdAt = new Date();
  const prisma = {
    $transaction: async (queries: Promise<unknown>[]) => Promise.all(queries),
    auditLog: {
      findMany: async () => [{ id: 2, actorId, createdAt, details: { action: "REVISE" } }, { id: 1, actorId, createdAt, details: {} }],
      count: async () => 2,
    },
    user: { findMany: async () => [] },
  } as unknown as PrismaService;
  const permissions = { assertCanManageCommunity: async () => {} } as unknown as PermissionService;
  const service = new ModerationService(prisma, permissions, {} as AiService, {} as FileService, {} as HookService);
  const history = await service.blocked({ sub: actorId, role: "USER", username: "test", sessionId: "test" }, 7, {});
  assert.deepEqual(history.items.map((item) => item.verdict), ["REVISE", "BLOCK"]);
});
