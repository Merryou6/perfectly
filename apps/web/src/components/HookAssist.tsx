import { useEffect, useRef, useState } from "react";
import type { HookAssistDraft, HookAssistInput } from "@perfectly/contracts";
import { eventHooksApi } from "@/services/event-hooks";

type Target = Omit<Extract<HookAssistInput, { kind: "hook" }>, "prompt">
  | Omit<Extract<HookAssistInput, { kind: "card-action" }>, "prompt">;

export function HookAssist({ communityId, target, onUse }: {
  communityId: number;
  target: Target;
  onUse: (draft: HookAssistDraft) => void;
}) {
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState<HookAssistDraft>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);

  async function generate() {
    if (!prompt.trim() || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setResult(undefined);
    setError("");
    try {
      const draft = await eventHooksApi.assist(communityId, { ...target, prompt: prompt.trim() }, controller.signal);
      if (!controller.signal.aborted) setResult(draft);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "生成服务不可用");
    } finally {
      request.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return <details className="hook-assist">
    <summary>自然语言生成{target.kind === "hook" ? "回调" : "动作"}</summary>
    <label className="field-label">生成要求
      <textarea className="text-area" rows={3} maxLength={1000} value={prompt} disabled={pending}
        onChange={(event) => { setPrompt(event.target.value); setResult(undefined); }} />
    </label>
    <button type="button" className="secondary-button" disabled={!prompt.trim() || pending}
      onClick={() => void generate()}>{pending ? "正在生成" : "生成建议"}</button>
    {error && <p role="alert" className="form-error">{error}</p>}
    {result && <section aria-label="生成建议">
      <dl>
        <dt>用途</dt><dd>{result.purpose}</dd>
        <dt>依赖参数</dt><dd>{result.parameters.join("、") || "无"}</dd>
        <dt>权限范围</dt><dd>{result.permission}</dd>
        <dt>影响</dt><dd>{result.impact}</dd>
      </dl>
      {result.kind === "hook" && <pre>{result.script}</pre>}
      <button type="button" className="secondary-button" onClick={() => { onUse(result); setResult(undefined); }}>填入编辑器</button>
    </section>}
  </details>;
}
