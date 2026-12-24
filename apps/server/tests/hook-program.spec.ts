import test from "node:test";
import assert from "node:assert/strict";
import type { Prisma } from "../src/generated/prisma/client";
import { catalog, projectEvent, storedScript } from "../src/modules/hooks/hook-program";
import { withEngine, compileScript } from "../src/modules/hooks/hook-engine";
const run = (script: string) => withEngine(script, execute => execute({
  input: { event: { type: "BEFORE_POST_VIEW" }, user: { id: 3, fields: { level: 4, coins: 0 } }, community: { id: 1 } },
  writable: ["coins"], defaults: { coins: 0 }, blocking: true,
}));

test("compiles a function body without executing it and reports source lines", async () => {
  await compileScript('throw Error("unused")');
  await assert.rejects(compileScript("return true;\nif (*)"), { line: 2 });
  await assert.rejects(run('user.fields.coins++;\nthrow Error("撤销")'), { line: 2 });
});
test("interrupts a busy script, then runs a fresh context", async () => {
  await assert.rejects(run("while(true) {}"), { timeout: true });
  const result = await run('if (user.fields.level < 5) { alert("等级不足"); return false }');
  assert.equal(result.denied, true);
  assert.equal(result.actions[0].text, "等级不足");
  assert.equal((await run('user.fields.coins += 5')).changes.coins, 5);
});
test("strict read-only identity, field scope, bounded effects and boolean decisions", async () => {
  for (const script of ['user.id = 1', 'user.fields.bad = 1', 'user.fields.level++', 'return user.fields.unknown < 5',
    'return 1', 'user.fields.coins = Infinity', 'for(let i=0;i<101;i++)alert("too much")']) await assert.rejects(run(script));
});

test("云盘事件只提供共享文件元数据，上传后与下载前按各自时机处理返回值", async () => {
  assert.equal(catalog.length, 18);
  assert.equal(storedScript({ when: [], actions: [] }), undefined);
  const file = { id: "fixture-uuid", name: "封面.png", size: 42, mimeType: "image/png", uploaderId: 7 };
  const input = await projectEvent({} as Prisma.TransactionClient, 1, { file: { ...file, ...{ shared: true, storagePath: "unavailable" } } });
  assert.deepEqual(input, { file });
  for (const type of ["AFTER_FILE_UPLOAD", "BEFORE_FILE_DOWNLOAD"]) {
    const definition = catalog.find(item => item.event === type)!;
    const out = await withEngine('console.log(file.name); return false', execute => execute({
      input: { event: { type }, user: { id: 7, fields: {} }, community: { id: 1 }, ...input },
      writable: [], defaults: {}, blocking: definition.blocking,
    }));
    assert.deepEqual(out.logs, [file.name]);
    assert.equal(out.denied, type === "BEFORE_FILE_DOWNLOAD");
  }
});
