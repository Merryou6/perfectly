import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { openAsBlob } from "node:fs";

const MODEL_REQUEST_TIMEOUT_MS = 60_000;

export class AiRequestError extends Error {
  constructor(readonly status: "TIMEOUT" | "ERROR" | "INVALID_OUTPUT" | "FALLBACK", message: string) {
    super(message);
  }
}

@Injectable()
export class AiService {
  constructor(private readonly config: ConfigService) {}

  metadata(purpose: "MODERATION" | "CARDS" | "HOOKS") {
    return {
      provider: this.config.get<string>("AI_PROVIDER", "openai-compatible").slice(0, 64),
      modelName: (this.config.get<string>(`AI_${purpose}_MODEL`) || this.config.get<string>("AI_MODEL") || "unconfigured").slice(0, 128),
    };
  }

  async transcribe(file: { path: string; name: string; mimeType: string }) {
    const base = this.config.get<string>("AI_BASE_URL");
    const key = this.config.get<string>("AI_API_KEY");
    const model = this.config.get<string>("AI_TRANSCRIPTION_MODEL");
    if (!base || !model) throw new AiRequestError("FALLBACK", "未配置语音转写服务");
    const signal = AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS);
    try {
      const form = new FormData();
      form.set("model", model);
      form.set("file", await openAsBlob(file.path, { type: file.mimeType }), file.name);
      const response = await fetch(`${base.replace(/\/+$/, "")}/audio/transcriptions`, {
        method: "POST", redirect: "error", signal, body: form,
        headers: key ? { Authorization: `Bearer ${key}` } : undefined,
      });
      if (!response.ok) throw new AiRequestError("ERROR", `语音转写服务返回 HTTP ${response.status}`);
      const payload = await response.json().catch(() => null);
      if (typeof payload?.text !== "string" || payload.text.length > 20_000) {
        throw new AiRequestError("INVALID_OUTPUT", "语音转写结果不符合格式或长度约束");
      }
      return payload.text.trim() as string;
    } catch (error) {
      if (error instanceof AiRequestError) throw error;
      throw new AiRequestError(signal.aborted ? "TIMEOUT" : "ERROR", signal.aborted ? "语音转写超时" : "语音转写服务不可用");
    }
  }

  async generate(purpose: "MODERATION" | "CARDS" | "HOOKS", instructions: string, data: unknown, imageDataUrl?: string | string[], reportVersion?: (version: string) => void) {
    const base = this.config.get<string>("AI_BASE_URL");
    const key = this.config.get<string>("AI_API_KEY");
    const { modelName } = this.metadata(purpose);
    if (!base || modelName === "unconfigured") throw new AiRequestError("FALLBACK", "未配置模型服务");
    const images = typeof imageDataUrl === "string" ? [imageDataUrl] : imageDataUrl ?? [];
    const signal = AbortSignal.timeout(MODEL_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${base.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST", redirect: "error", signal,
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({
          model: modelName,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: images.length ? [
              { type: "text", text: JSON.stringify(data) },
              ...images.map((url) => ({ type: "image_url", image_url: { url } })),
            ] : JSON.stringify(data) },
          ],
        }),
      });
      if (!response.ok) throw new AiRequestError("ERROR", `模型服务返回 HTTP ${response.status}`);
      const body = await response.json().catch(() => null);
      const providedVersion = body?.model_version ?? (body?.model !== modelName ? body?.model : undefined);
      if (typeof providedVersion === "string" && providedVersion.trim()) reportVersion?.(providedVersion.trim().slice(0, 128));
      const content: unknown = body?.choices?.[0]?.message?.content;
      if (typeof content !== "string" || content.length > 50_000) {
        throw new AiRequestError("INVALID_OUTPUT", "模型未返回有效的 JSON 响应");
      }
      try {
        return JSON.parse(content) as unknown;
      } catch {
        throw new AiRequestError("INVALID_OUTPUT", "模型输出不是有效的 JSON");
      }
    } catch (error) {
      if (error instanceof AiRequestError) throw error;
      throw new AiRequestError(signal.aborted ? "TIMEOUT" : "ERROR", signal.aborted ? "模型调用超时" : "模型服务不可用");
    }
  }
}
