// تبدیل گفتار به متن (گوش ایجنت)
//
// نوع http    → هر سرویس ایرانی که فایل صوتی را با multipart می‌گیرد (مثل آوانگار)
// نوع openai  → API سازگار با OpenAI (/audio/transcriptions)، مثلاً Whisper یا مدل متن‌باز روی سرور خودتان
// نوع chat    → مدل چتی که صدا را مستقیم می‌شنود (/chat/completions با input_audio)، مثل Gemini در هوش مصنوعی لیارا
//
// تنظیم هر موتور یا از متغیرهای محیطی با پیشوند STT_ می‌آید (موتور «env») یا از پنل ← سرویس‌های هوش مصنوعی.
// چند موتور می‌توانند هم‌زمان تعریف شوند: یکی اصلی، یکی برای بررسی دوباره‌ی موارد مبهم (lib/stt-hybrid.ts).
//
// نام خودروها به سرویس داده می‌شود تا درست بنویسد:
//   openai: فیلد prompt (متن راهنما) — PROMPT=auto (پیش‌فرض) | off | متن دلخواه
//   http:   در EXTRA_FIELDS جای‌نگهدارهای {{vocab}} ، {{vocab_lines}} ، {{vocab_json}} و {{prompt}}

import { authHeaders, extraFields, getByPath, messageText, reasoningFor, rejectedReasoning, type Cfg } from "./http";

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

/** قالب صدا برای input_audio از روی نوع فایل */
export function audioFormat(mime: string, filename = ""): string {
  const s = `${mime} ${filename}`.toLowerCase();
  if (/mpeg|mp3/.test(s)) return "mp3";
  if (/webm/.test(s)) return "webm";
  if (/ogg|opus/.test(s)) return "ogg";
  if (/flac/.test(s)) return "flac";
  if (/m4a|mp4|aac/.test(s)) return /aac/.test(s) && !/m4a|mp4/.test(s) ? "aac" : "m4a";
  return "wav";
}

const SILENCE = /^[\s.…\-–—]*$|^[\[(（]?\s*(silence|no speech|inaudible|سکوت|صدایی نیست|نامفهوم)\s*[\])）]?\.?$/i;

/** پاک کردن پاسخ مدل: فقط خود متن، بدون برچسب و نقل‌قول و کد */
export function cleanTranscript(raw: string): string {
  let t = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/```[a-z]*\n?|```/gi, "").trim();
  t = t.replace(/^(transcript(ion)?|متن(\s+گفته‌شده)?|رونویسی)\s*[:：]\s*/i, "").trim();
  if (/^(["«“'][\s\S]*["»”'])$/.test(t)) t = t.slice(1, -1).trim();
  return SILENCE.test(t) ? "" : t;
}

class ChatAudioStt implements SttProvider {
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {}
  async transcribe(audio: Buffer, mime: string, filename = "audio.wav", hints?: SttHints): Promise<SttResult> {
    const cfg = this.cfg;
    const base = cfg("BASE_URL").replace(/\/+$/, "").replace(/\/chat\/completions$/, "");
    if (!base) throw new Error("نشانی سرویس (BASE_URL) تنظیم نشده است");
    const model = cfg("MODEL");
    if (!model) throw new Error("نام مدل (MODEL) تنظیم نشده است");
    const vocab = sttPrompt(cfg, hints);
    const system = [
      "You are a speech-to-text engine for a car dealership in Iran. The audio is a customer speaking Persian (Farsi).",
      "Write exactly what is said, word for word, in Persian script. Do not translate, answer, summarize or correct the speaker.",
      "Write car model names the way they are written in the list below when the speaker says one of them.",
      "Output only the transcript, with no quotes, labels or explanation. If there is no clear speech, output nothing.",
      vocab ? `\n${vocab}` : "",
    ].join("\n");
    const body: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: [
            { type: "text", text: "متن دقیق این صدا را بنویس." },
            { type: "input_audio", input_audio: { data: audio.toString("base64"), format: audioFormat(mime, filename) } },
          ],
        },
      ],
      temperature: 0,
      max_tokens: Number(cfg("MAX_TOKENS", "2000")) || 2000,
      stream: false,
    };
    const effort = reasoningFor(base, model, cfg("REASONING_EFFORT"));
    if (effort) body.reasoning_effort = effort;
    const send = () =>
      fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(cfg) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs(cfg)),
      });
    let res = await send();
    if (!res.ok) {
      const errText = await res.text();
      if (body.reasoning_effort && rejectedReasoning(base, model, res.status)) {
        delete body.reasoning_effort;
        res = await send();
        if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
      } else throw new Error(`STT HTTP ${res.status}: ${errText.slice(0, 300)}`);
    }
    const data = (await res.json()) as { choices?: { message?: { content?: unknown }; finish_reason?: string }[] };
    const choice = data?.choices?.[0];
    const text = cleanTranscript(messageText(choice?.message?.content));
    if (!text && choice?.finish_reason === "length") throw new Error("STT: پاسخ خالی ماند چون سقف توکن پر شد؛ MAX_TOKENS را بیشتر کنید");
    return { text };
  }
}

export const STT_PROVIDERS = ["http", "openai", "chat"] as const;

export function makeStt(provider: string, id: string, name: string, cfg: Cfg): SttProvider | null {
  if (provider === "http") return new HttpStt(id, name, cfg);
  if (provider === "openai") return new OpenAIStt(id, name, cfg);
  if (provider === "chat") return new ChatAudioStt(id, name, cfg);
  return null;
}
