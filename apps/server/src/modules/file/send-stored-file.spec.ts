import "reflect-metadata";
import { Controller, Get, Module, Res } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { Response } from "express";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { HttpExceptionFilter } from "../../common/http-exception.filter";
import { sendStoredFile } from "./send-stored-file";

test("sendStoredFile serves files inside dotfile directories and maps missing files to HTTP 404", async () => {
  const root = await mkdtemp(join(tmpdir(), "perfectly-send-file-"));
  const dotDir = join(root, ".local", "uploads");
  const existingPath = join(dotDir, "sample-id");
  const missingPath = join(dotDir, "missing-id");
  await mkdir(dotDir, { recursive: true });
  await writeFile(existingPath, "hello-perfectly");

  @Controller("test-files")
  class TestFileController {
    @Get("content")
    async content(@Res() res: Response) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      await sendStoredFile(res, existingPath);
    }

    @Get("download")
    async download(@Res() res: Response) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      await sendStoredFile(res, existingPath, "测试附件.txt");
    }

    @Get("missing-content")
    async missingContent(@Res() res: Response) {
      res.setHeader("Content-Type", "image/png");
      await sendStoredFile(res, missingPath);
    }

    @Get("missing-download")
    async missingDownload(@Res() res: Response) {
      res.setHeader("Content-Type", "image/png");
      await sendStoredFile(res, missingPath, "丢失.png");
    }
  }

  @Module({ controllers: [TestFileController] })
  class TestModule {}

  const app = await NestFactory.create(TestModule, { logger: false });
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(0, "127.0.0.1");

  try {
    const base = await app.getUrl();

    const contentRes = await fetch(`${base}/test-files/content`);
    assert.equal(contentRes.status, 200);
    assert.equal(await contentRes.text(), "hello-perfectly");

    const downloadRes = await fetch(`${base}/test-files/download`);
    assert.equal(downloadRes.status, 200);
    assert.match(downloadRes.headers.get("content-disposition") ?? "", /^attachment;/);
    assert.equal(await downloadRes.text(), "hello-perfectly");

    for (const path of ["missing-content", "missing-download"]) {
      const res = await fetch(`${base}/test-files/${path}`);
      assert.equal(res.status, 404);
      assert.match(res.headers.get("content-type") ?? "", /application\/json/);
      assert.equal(res.headers.get("content-disposition"), null);
      const body = await res.json() as { code: number; message: string; data: null };
      assert.equal(body.code, 404);
      assert.equal(body.message, "文件不存在");
      assert.equal(body.data, null);
    }
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});
