// اتصال به مدل زبانی (مغز ایجنت)
// پیش‌فرض: هر سرویسی که API سازگار با OpenAI دارد (/chat/completions):
// سرویس‌های ابری ایرانی، یا مدل متن‌باز روی سرور خودتان با Ollama یا vLLM.
// برای تست بدون کلید: LLM_PROVIDER=mock

import { mockChat } from "../agent/mock";
import { authHeaders, messageText, reasoningFor, rejectedReasoning, type Cfg } from "./http";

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

/**
 * پیام‌ها را برای همه‌ی مدل‌ها قابل قبول می‌کند:
 * - بعضی مدل‌ها (مثل Gemini) می‌خواهند گفت‌وگو با پیام کاربر شروع شود، ولی گفت‌وگوی ما با خوشامد دستیار شروع می‌شود؛
 *   پیش از آن یک پیام کوتاه کاربر گذاشته می‌شود.
 * - پیام‌های پشت‌سرهم با یک نقش (بدون فراخوانی ابزار) یکی می‌شوند، چون بعضی مدل‌ها نوبت‌های یک‌درمیان می‌خواهند.
 */
export function normalizeMessages(messages: ChatMessage[]): ChatMessage[] {
  const system = messages.filter((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  const out: ChatMessage[] = [];
  for (const m of rest) {
    const prev = out[out.length - 1];
    const plain = (x: ChatMessage | undefined) => x && (x.role === "user" || (x.role === "assistant" && !x.tool_calls?.length));
    if (prev && plain(prev) && plain(m) && prev.role === m.role) {
      out[out.length - 1] = { ...prev, content: `${prev.content}\n\n${m.content}` } as ChatMessage;
      continue;
    }
    out.push(m);
  }
  if (out[0] && out[0].role !== "user") out.unshift({ role: "user", content: "(تماس وصل شد)" });
  const sys = system.length > 1 ? [{ role: "system" as const, content: system.map((m) => m.content).join("\n\n") }] : system;
  return [...sys, ...out];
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

    const messages = normalizeMessages(req.messages).map((m) => {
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
    const effort = reasoningFor(baseUrl, String(body.model), env("REASONING_EFFORT"));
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
          if (body.reasoning_effort && rejectedReasoning(baseUrl, String(body.model), res.status)) {
            delete body.reasoning_effort;
            attempt--;
            continue;
          }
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
