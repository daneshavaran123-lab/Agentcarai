// تبدیل گفتار به متن (گوش ایجنت)
//
// نوع http    → هر سرویس ایرانی که فایل صوتی را با multipart می‌گیرد (مثل آوانگار)
// نوع openai  → API سازگار با OpenAI (/audio/transcriptions)، مثلاً Whisper یا مدل متن‌باز روی سرور خودتان
//
// تنظیم هر موتور یا از متغیرهای محیطی با پیشوند STT_ می‌آید (موتور «env») یا از پنل ← سرویس‌های هوش مصنوعی.
// چند موتور می‌توانند هم‌زمان تعریف شوند: یکی اصلی، یکی برای بررسی دوباره‌ی موارد مبهم (lib/stt-hybrid.ts).
//
// نام خودروها به سرویس داده می‌شود تا درست بنویسد:
//   openai: فیلد prompt (متن راهنما) — PROMPT=auto (پیش‌فرض) | off | متن دلخواه
//   http:   در EXTRA_FIELDS جای‌نگهدارهای {{vocab}} ، {{vocab_lines}} ، {{vocab_json}} و {{prompt}}

import { authHeaders, extraFields, getByPath, type Cfg } from "./http";

/** واژه‌های مهم برای این تماس (نام خودروها) */
export type SttHints = { vocab: string[]; prompt: string };

/** متن شنیده‌شده و اگر سرویس داد، میزان اطمینان (۰ تا ۱) */
export type SttResult = { text: string; confidence?: number };

export interface SttProvider {
  /** شناسه‌ی موتور (env یا شناسه‌ی پنل) */
  id: string;
  /** نام نمایشی */
  name: string;
  transcribe(audio: Buffer, mime: string, filename?: string, hints?: SttHints): Promise<SttResult>;
}

/** متن راهنما طبق PROMPT */
export function sttPrompt(cfg: Cfg, hints?: SttHints): string {
  const mode = cfg("PROMPT", "auto");
  if (mode === "off") return "";
  if (mode === "auto") return hints?.prompt ?? "";
  return mode;
}

function fillPlaceholders(cfg: Cfg, value: string, hints?: SttHints): string {
  if (!value.includes("{{")) return value;
  const max = Number(cfg("VOCAB_MAX", "300")) || 300;
  const vocab = (hints?.vocab ?? []).slice(0, max);
  return value
    .replaceAll("{{vocab_json}}", JSON.stringify(vocab))
    .replaceAll("{{vocab_lines}}", vocab.join("\n"))
    .replaceAll("{{vocab}}", vocab.join(","))
    .replaceAll("{{prompt}}", sttPrompt(cfg, hints));
}

/** عدد اطمینان: ۰ تا ۱، یا ۰ تا ۱۰۰ که به ۰ تا ۱ تبدیل می‌شود */
function toConfidence(v: unknown): number | undefined {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return undefined;
  return n > 1 ? Math.min(1, n / 100) : n;
}

const timeoutMs = (cfg: Cfg) => Number(cfg("TIMEOUT_MS", "20000")) || 20000;

class HttpStt implements SttProvider {
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {}
  async transcribe(audio: Buffer, mime: string, filename = "audio.wav", hints?: SttHints): Promise<SttResult> {
    const cfg = this.cfg;
    const url = cfg("URL");
    if (!url) throw new Error("نشانی سرویس (URL) تنظیم نشده است");
    const form = new FormData();
    form.append(cfg("FILE_FIELD", "file"), new Blob([new Uint8Array(audio)], { type: mime }), filename);
    for (const [k, v] of Object.entries(extraFields(cfg, "EXTRA_FIELDS"))) form.append(k, fillPlaceholders(cfg, v, hints));
    const res = await fetch(url, { method: "POST", headers: authHeaders(cfg), body: form, signal: AbortSignal.timeout(timeoutMs(cfg)) });
    const text = await res.text();
    if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${text.slice(0, 300)}`);
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { text: text.trim() };
    }
    const value = getByPath(data, cfg("RESPONSE_PATH", "text"));
    const confPath = cfg("CONFIDENCE_PATH");
    return {
      text: typeof value === "string" ? value.trim() : "",
      confidence: confPath ? toConfidence(getByPath(data, confPath)) : undefined,
    };
  }
}

class OpenAIStt implements SttProvider {
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {}
  async transcribe(audio: Buffer, mime: string, filename = "audio.wav", hints?: SttHints): Promise<SttResult> {
    const cfg = this.cfg;
    const base = cfg("BASE_URL").replace(/\/+$/, "");
    if (!base) throw new Error("نشانی سرویس (BASE_URL) تنظیم نشده است");
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), filename);
    form.append("model", cfg("MODEL", "whisper-1"));
    form.append("language", "fa");
    const verbose = cfg("RESPONSE_FORMAT") === "verbose_json";
    if (verbose) form.append("response_format", "verbose_json");
    const prompt = sttPrompt(cfg, hints);
    if (prompt) form.append("prompt", prompt);
    const res = await fetch(`${base}/audio/transcriptions`, {
      method: "POST",
      headers: authHeaders(cfg),
      body: form,
      signal: AbortSignal.timeout(timeoutMs(cfg)),
    });
    if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { text?: string; segments?: { avg_logprob?: number }[] };
    let confidence: number | undefined;
    // در پاسخ verbose_json، میانگین avg_logprob بخش‌ها به احتمال تبدیل می‌شود
    const lp = (data.segments ?? []).map((s) => s.avg_logprob).filter((x): x is number => typeof x === "number");
    if (verbose && lp.length) confidence = Math.exp(lp.reduce((a, b) => a + b, 0) / lp.length);
    return { text: String(data?.text ?? "").trim(), confidence };
  }
}

export const STT_PROVIDERS = ["http", "openai"] as const;

export function makeStt(provider: string, id: string, name: string, cfg: Cfg): SttProvider | null {
  if (provider === "http") return new HttpStt(id, name, cfg);
  if (provider === "openai") return new OpenAIStt(id, name, cfg);
  return null;
}
