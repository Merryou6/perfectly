'use strict';
const { parentPort } = require('node:worker_threads');
const { getQuickJS } = require('quickjs-emscripten');
const { parse } = require('acorn');

// This function is compiled only in the guest. Its closure is distinct from the callback's.
function execute(callback, json) {
  'use strict';
  const { input, writable, defaults, blocking } = JSON.parse(json);
  const changes = Object.create(null), actions = [], logs = [];
  let bytes = 0;
  const stringify = JSON.stringify, finite = Number.isFinite, has = Object.hasOwn;
  const fail = message => { throw new Error(message); };
  const freeze = value => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      for (const item of Object.values(value)) freeze(item);
      Object.freeze(value);
    }
    return value;
  };
  const text = (value, max = 255) => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail('请提供有效的纯文本消息');
    return value.trim();
  };
  const record = (type, value) => {
    if (actions.length >= 100) fail('动作超过100次');
    actions.push({ type, text: text(value) });
  };
  const fields = input.user.fields;
  const unavailable = () => fail('字段不可用');
  const readonly = () => fail('未获准修改该字段');
  const proxy = new Proxy(fields, {
    get(target, key) { return has(target, key) ? target[key] : unavailable(); },
    set(target, key, value) {
      if (!has(target, key)) unavailable();
      if (!writable.includes(key)) readonly();
      if (value !== null && typeof value !== 'boolean' && typeof value !== 'string' && !finite(value)) fail('字段值类型不正确');
      changes[key] = value;
      target[key] = value === null ? defaults[key] : value;
      return true;
    },
    deleteProperty: readonly, defineProperty: readonly, setPrototypeOf: readonly, preventExtensions: readonly,
  });
  input.user.fields = proxy;
  if (input.event.type !== 'AFTER_MEMBER_LEAVE') input.user.notify = value => record('NOTIFY', value);
  Object.freeze(input.user);
  input.community.broadcast = value => record('BROADCAST', value);
  input.community.publishAnnouncement = (title, body) => record('ANNOUNCE', text(title, 60) + (body === undefined ? '' : '\n\n' + text(body)));
  input.alert = value => record('ALERT', value);
  input.console = { log(...values) {
    if (bytes >= 16384) return;
    const line = values.map(value => typeof value === 'object' ? stringify(value) : String(value)).join(' ');
    const limit = Math.floor((16384 - bytes) / 4);
    if (line.length >= limit) { logs.push(line.slice(0, Math.max(0, limit - 6)) + '…[截断]'); bytes = 16384; }
    else { logs.push(line); bytes += 4 * (line.length + 1); }
  } };
  freeze(input);
  const result = callback(...Object.values(input));
  if (blocking && result !== undefined && typeof result !== 'boolean') fail('前置回调只能返回布尔值或不返回');
  if (result && typeof result.then === 'function') fail('回调只能同步执行');
  return stringify({ denied: blocking && result === false, changes, actions, logs });
}

function scriptBody(script, keys) {
  const source = '(function (' + keys.join(',') + '){"use strict";\n' + script + '\n})';
  const ast = parse(source, { ecmaVersion: 'latest', locations: true });
  if (ast.body.length !== 1 || ast.body[0].expression?.type !== 'FunctionExpression') throw Error('只允许填写函数体');
  const stack = [ast];
  while (stack.length) {
    const node = stack.pop();
    if (node.async || node.generator || ['ImportExpression', 'AwaitExpression'].includes(node.type) ||
      (node.type === 'Identifier' && ['require', 'process', 'fetch', 'eval', 'Function', 'Promise', 'globalThis', 'WebAssembly', 'setInterval', 'setTimeout'].includes(node.name))) {
      throw Object.assign(Error('脚本只能使用同步计算和事件方法'), { loc: node.loc.start });
    }
    for (const child of Object.values(node)) if (child && typeof child === 'object') stack.push(child);
  }
  return source;
}

function run(module, { script, context }) {
  const keys = context ? [...Object.keys(context.input), 'alert', 'console'] : [];
  const source = scriptBody(script, keys);
  const runtime = module.newRuntime();
  runtime.setMemoryLimit(32 * 1024 * 1024);
  runtime.setMaxStackSize(512 * 1024);
  const deadline = performance.now() + 500;
  runtime.setInterruptHandler(() => performance.now() >= deadline);
  const vm = runtime.newContext();
  const handles = [];
  function take(result) {
    if (result.error) {
      const error = result.error.consume(handle => vm.dump(handle));
      const at = /hook\.js:(\d+)(?::(\d+))?/.exec(error?.stack || '');
      throw Object.assign(Error(String(error?.message || error || '脚本错误').slice(0, 255)), {
        timeout: performance.now() >= deadline || error?.message === 'interrupted',
        loc: at && { line: +at[1], column: Number(at[2] || 1) - 1 },
      });
    }
    handles.push(result.value);
    return result.value;
  }
  try {
    const callback = take(vm.evalCode(source, 'hook.js', { type: 'global' }));
    if (!context) return null;
    const engine = take(vm.evalCode('(' + execute.toString() + ')', 'context.js'));
    const input = vm.newString(JSON.stringify(context));
    handles.push(input);
    const output = take(vm.callFunction(engine, vm.undefined, callback, input));
    const raw = vm.getString(output);
    if (Buffer.byteLength(raw) > 196608) throw Error('回调输出超限');
    return JSON.parse(raw);
  } finally {
    for (const handle of handles) handle.dispose();
    vm.dispose();
    runtime.dispose();
  }
}

getQuickJS().then(module => {
  parentPort.once('message', request => {
    try { parentPort.postMessage({ result: run(module, request) }); }
    catch (error) {
      const line = Math.min(request.script.split('\n').length, Math.max(1, (error.loc?.line ?? 2) - 1));
      parentPort.postMessage({ error: error.timeout ? '执行超时' : error.message.replace(/ \(\d+:\d+\)$/, '').slice(0, 255),
        timeout: !!error.timeout, line, column: (error.loc?.column ?? 0) + 1 });
    }
  });
  parentPort.postMessage({ ready: true });
});
