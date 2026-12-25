import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigService } from "@nestjs/config";
import { AiRequestError, AiService } from "./ai.service";

test("装修、回调、审核和转写分别在一分钟后中止，并保留超时错误类型", async (t) => {
  const ai = new AiService(new ConfigService({
    AI_BASE_URL: "http://127.0.0.1/v1",
    AI_MODEL: "test",
    AI_TRANSCRIPTION_MODEL: "test",
  }));
  const timeout = t.mock.method(AbortSignal, "timeout", () =>
    AbortSignal.abort(new DOMException("Timed out", "TimeoutError")));
  const request = t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    init.signal?.throwIfAborted();
    throw new Error("请求未传递超时信号");
  });
  const isTimeout = (error: unknown) => error instanceof AiRequestError && error.status === "TIMEOUT";
  for (const purpose of ["CARDS", "HOOKS", "MODERATION"] as const) {
    await assert.rejects(ai.generate(purpose, "test", {}), isTimeout);
  }
  await assert.rejects(ai.transcribe({ path: __filename, name: "sample.wav", mimeType: "audio/wav" }), isTimeout);
  assert.equal(request.mock.callCount(), 4);
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0]), [60_000, 60_000, 60_000, 60_000]);
});
