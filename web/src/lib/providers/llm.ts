// اتصال به مدل زبانی (مغز ایجنت)
// پیش‌فرض: هر سرویسی که API سازگار با OpenAI دارد (/chat/completions):
// سرویس‌های ابری ایرانی، یا مدل متن‌باز روی سرور خودتان با Ollama یا vLLM.
// برای تست بدون کلید: LLM_PROVIDER=mock

import { mockChat } from "../agent/mock";
import { authHeaders, messageText, type Cfg } from "./http";

export type ToolCall = { id: string; name: string; arguments: string };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string; tool_calls?: ToolCall[] }
  | { role: "tool"; content: string; tool_call_id: string; name: string };

export type ToolSpec = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ChatRequest = {
  messages: ChatMessage[];
  tools?: ToolSpec[]; // فقط در حالت native
  temperature?: number;
  maxTokens?: number;
};

export type ChatResponse = { content: string; toolCalls: ToolCall[] };

export interface LlmProvider {
  id: string;
  name: string;
  model: string;
  /** native: فراخوانی ابزار استاندارد؛ json: ابزارها از طریق خروجی JSON */
  toolMode: "native" | "json";
  chat(req: ChatRequest): Promise<ChatResponse>;
}

class OpenAICompatibleProvider implements LlmProvider {
  toolMode: "native" | "json";
  model: string;
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {
    this.toolMode = cfg("TOOL_MODE", "json") === "native" ? "native" : "json";
    this.model = cfg("MODEL");
  }

  async chat(req: ChatRequest): Promise<ChatResponse> {
    const env = this.cfg;
    const baseUrl = env("BASE_URL").replace(/\/+$/, "");
    if (!baseUrl) throw new Error("نشانی مدل زبانی (BASE_URL) تنظیم نشده است");
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    Object.assign(headers, authHeaders(env));

    const messages = req.messages.map((m) => {
      if (m.role === "assistant" && m.tool_calls?.length) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.tool_calls.map((t) => ({
            id: t.id,
            type: "function",
            function: { name: t.name, arguments: t.arguments },
          })),
        };
      }
      return m;
    });

    const body: Record<string, unknown> = {
      model: env("MODEL"),
      messages,
      temperature: req.temperature ?? Number(env("TEMPERATURE", "0.3")),
      // سقف تنظیم‌شده هیچ‌وقت پایین‌تر نمی‌رود: مدل‌های فکرکننده توکن فکر را هم از همین سقف کم می‌کنند
      max_tokens: Math.max(req.maxTokens ?? 0, Number(env("MAX_TOKENS", "700")) || 700),
      stream: false,
    };
    const effort = env("REASONING_EFFORT");
    if (effort) body.reasoning_effort = effort;
    if (req.tools?.length && this.toolMode === "native") {
      body.tools = req.tools.map((t) => ({ type: "function", function: t }));
      body.tool_choice = "auto";
    }

    const timeout = Number(env("TIMEOUT_MS", "30000")) || 30000;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${baseUrl}/chat/completions`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          const err = new Error(`LLM HTTP ${res.status}: ${text.slice(0, 300)}`);
          if (res.status >= 500 || res.status === 429) {
            lastErr = err;
            continue;
          }
          throw err;
        }
        const data = await res.json();
        const msg = data?.choices?.[0]?.message ?? {};
        const toolCalls: ToolCall[] = (msg.tool_calls ?? []).map(
          (t: { id?: string; function?: { name?: string; arguments?: unknown } }, i: number) => ({
            id: t.id || `call_${Date.now()}_${i}`,
            name: t.function?.name ?? "",
            arguments:
              typeof t.function?.arguments === "string"
                ? t.function.arguments
                : JSON.stringify(t.function?.arguments ?? {}),
          }),
        );
        const content = messageText(msg.content);
        if (!content.trim() && !toolCalls.length && data?.choices?.[0]?.finish_reason === "length") {
          throw new Error("LLM: پاسخ خالی ماند چون سقف توکن پر شد؛ MAX_TOKENS را بیشتر کنید");
        }
        return { content, toolCalls };
      } catch (e) {
        lastErr = e;
        if (e instanceof Error && (e.message.startsWith("LLM HTTP 4") || e.message.startsWith("LLM: "))) throw e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("LLM request failed");
  }
}

class MockProvider implements LlmProvider {
  id = "mock";
  name = "حالت نمایشی";
  model = "mock";
  toolMode = "json" as const;
  async chat(req: ChatRequest): Promise<ChatResponse> {
    return { content: mockChat(req.messages), toolCalls: [] };
  }
}

export const LLM_PROVIDERS = ["openai", "mock"] as const;

export function makeLlm(provider: string, id: string, name: string, cfg: Cfg): LlmProvider {
  return provider === "mock" ? new MockProvider() : new OpenAICompatibleProvider(id, name, cfg);
}
