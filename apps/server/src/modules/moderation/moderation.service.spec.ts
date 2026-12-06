import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { PermissionService } from "../../common/permissions/permission.service";
import type { PrismaService } from "../../prisma/prisma.service";
import { AiRequestError, type AiService } from "../ai/ai.service";
import type { FileService } from "../file/file.service";
import { ModerationService } from "./moderation.service";

const ref = { targetType: "FILE", communityId: 7, sectionId: null, authorId: 3 } as const;
const audio = { path: "/unused.wav", name: "test.wav", mimeType: "audio/wav" };
const rule = { id: 1, word: "需要复核", action: "PENDING" };

function setup(transcript: () => string, words = [rule]) {
  const prisma = {
    moderationPolicy: { findUnique: async () => ({ aiEnabled: true, mediumRisk: "PENDING", onFailure: "PENDING" }) },
    sensitiveWord: { findMany: async () => words },
  } as unknown as PrismaService;
  const transcribe = mock.fn(transcript);
  const generate = mock.fn(async () => ({
    riskLevel: "LOW", labels: [], recommendation: "PASS", rationale: "测试模型返回",
  }));
  const service = new ModerationService(prisma, {} as PermissionService, {
    metadata: () => ({ provider: "test", modelName: "test-review" }),
    transcribe,
    generate,
  } as unknown as AiService, {} as FileService);
  return { service, transcribe, generate };
}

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
