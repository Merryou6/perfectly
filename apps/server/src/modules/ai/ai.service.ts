import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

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

  async generate(purpose: "MODERATION" | "CARDS" | "HOOKS", instructions: string, data: unknown, imageDataUrl?: string) {
    const base = this.config.get<string>("AI_BASE_URL");
    const key = this.config.get<string>("AI_API_KEY");
    const { modelName } = this.metadata(purpose);
    if (!base || modelName === "unconfigured") throw new AiRequestError("FALLBACK", "未配置模型服务");
    const signal = AbortSignal.timeout(8_000);
    try {
      const response = await fetch(`${base.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST", redirect: "error", signal,
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({
          model: modelName,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: imageDataUrl ? [
              { type: "text", text: JSON.stringify(data) },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ] : JSON.stringify(data) },
          ],
        }),
      });
      if (!response.ok) throw new AiRequestError("ERROR", `模型服务返回 HTTP ${response.status}`);
      const body = await response.json().catch(() => null);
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
