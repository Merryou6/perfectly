import { HttpException, type ExecutionContext } from "@nestjs/common";
import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, readFile, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";
import { firstValueFrom, of, Subject } from "rxjs";
import { discardReceivedUpload, diskUploadStorage, type ReceivedUpload } from "./receive-upload";
import { UploadAdmissionInterceptor } from "./upload-admission.interceptor";

test("multipart storage streams into a private file and cleans up idempotently", async () => {
  const file = await new Promise<Pick<ReceivedUpload, "path" | "temporaryDirectory" | "size">>((resolve, reject) =>
    diskUploadStorage._handleFile({}, { stream: Readable.from([Buffer.from("one"), Buffer.from("two")]) }, (error, info) =>
      error ? reject(error) : resolve(info!)));
  try {
    assert.equal(file.size, 6);
    assert.equal(await readFile(file.path, "utf8"), "onetwo");
    if (process.platform !== "win32") {
      assert.equal((await stat(file.temporaryDirectory)).mode & 0o077, 0);
      assert.equal((await stat(file.path)).mode & 0o077, 0);
    }
  } finally {
    await discardReceivedUpload(file);
    await discardReceivedUpload(file);
  }
  await assert.rejects(access(file.path, constants.F_OK));
});

test("admission rejects duplicate and excessive concurrent requests before parsing and releases slots on error", async () => {
  const admission = new UploadAdmissionInterceptor();
  const headers = new Map<string, string>();
  const context = (sub: number) => ({ switchToHttp: () => ({
    getRequest: () => ({ user: { sub } }),
    getResponse: () => ({ setHeader: (name: string, value: string) => headers.set(name, value) }),
  }) }) as unknown as ExecutionContext;
  const status = (expected: number) => (error: unknown) => error instanceof HttpException && error.getStatus() === expected;
  const capacity = [1, 2, 3, 4].map((sub) => {
    const upstream = new Subject();
    const request = firstValueFrom(admission.intercept(context(sub), { handle: () => upstream })).catch((error: unknown) => error);
    return { upstream, request };
  });
  const blocked = { handle: () => { assert.fail("rejected request must not reach multipart parser"); } };
  try {
    await assert.rejects(firstValueFrom(admission.intercept(context(1), blocked)), status(429));
    await assert.rejects(firstValueFrom(admission.intercept(context(5), blocked)), status(503));
    assert.equal(headers.get("Retry-After"), "3");
  } finally {
    for (const { upstream } of capacity) upstream.error(new Error("request stopped"));
    await Promise.all(capacity.map(({ request }) => request));
  }
  await setImmediate();
  assert.equal(await firstValueFrom(admission.intercept(context(1), { handle: () => of("accepted") })), "accepted");
});
