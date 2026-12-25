import { Worker } from "node:worker_threads";
import { join } from "node:path";

export type Value = number | boolean | string | null;
export interface ScriptContext {
  input: Record<string, unknown>;
  defaults: Record<string, Value>;
  writable: string[];
  blocking: boolean;
}
export interface ScriptOutput {
  changes: Record<string, Value>;
  denied: boolean;
  actions: Array<{ type: "ANNOUNCE" | "BROADCAST" | "NOTIFY" | "ALERT"; text: string }>;
  logs: string[];
}
export class ScriptFailure extends Error {
  constructor(message: string, readonly line = 1, readonly column = 1, readonly timeout = false) { super(message); }
}

let active = 0;
export async function withEngine<T>(script: string, use: (execute: (input?: ScriptContext) => Promise<ScriptOutput>) => Promise<T>) {
  if (!script.trim() || Buffer.byteLength(script) > 16384) throw new ScriptFailure("请填写16KiB以内的脚本");
  if (active >= 24) throw new ScriptFailure("同时执行的脚本过多");
  const worker = new Worker(join(__dirname, "hook.worker.cjs"), { resourceLimits: { maxOldGenerationSizeMb: 64 } });
  active++;
  let failed: Error | undefined;
  let rejectCurrent: (error: Error) => void;
  const fail = (error: Error) => { failed = error; rejectCurrent(error); };
  worker.once("error", fail);
  worker.once("exit", code => { if (code) fail(new ScriptFailure("脚本工作线程已停止")); });
  const timer = setTimeout(() => {
    fail(new ScriptFailure("执行超时", 1, 1, true));
    void worker.terminate();
  }, 3000);
  function receive() {
    return new Promise<ScriptOutput>((resolve, reject) => {
      rejectCurrent = reject;
      if (failed) return reject(failed);
      worker.once("message", response => response.error !== undefined
        ? reject(new ScriptFailure(response.error, response.line, response.column, response.timeout))
        : resolve(response.result));
    });
  }
  try {
    await receive(); // Allocate the engine before starting the database transaction.
    return await use(async context => {
      const result = receive();
      if (!failed) worker.postMessage({ script, context });
      return result;
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    active--;
  }
}
export const compileScript = (script: string) => withEngine(script, async execute => { await execute(); });
