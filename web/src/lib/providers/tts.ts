// تبدیل متن به گفتار (صدای ایجنت)
//
// نوع http    → هر سرویس ایرانی متن‌به‌گفتار
//   BODY_TEMPLATE  → بدنه‌ی JSON درخواست؛ {{text}} با متن جایگزین می‌شود
//   RESPONSE_TYPE  → audio (خود فایل صوتی) | json-url (لینک فایل در JSON) | json-base64
//   RESPONSE_PATH  → مسیر لینک یا base64 در JSON، مثل data.url
// نوع openai  → API سازگار با OpenAI (/audio/speech)، مثلاً Piper روی سرور خودتان
// تنظیم از متغیرهای TTS_* (موتور env) یا از پنل ← سرویس‌های هوش مصنوعی

import { authHeaders, getByPath, type Cfg } from "./http";

export type TtsResult = { audio: Buffer; mime: string };

export interface TtsProvider {
  id: string;
  name: string;
  synthesize(text: string): Promise<TtsResult>;
}

/** نوع فایل صوتی از روی چند بایت اول */
export function sniffMime(buf: Buffer, fallback = "audio/mpeg"): string {
  const head = buf.subarray(0, 12).toString("latin1");
  if (head.startsWith("RIFF")) return "audio/wav";
  if (head.startsWith("OggS")) return "audio/ogg";
  if (head.startsWith("fLaC")) return "audio/flac";
  if (head.slice(4, 8) === "ftyp") return "audio/mp4";
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "audio/webm";
  if (head.startsWith("ID3") || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return fallback;
}

/** PCM خام ۱۶ بیتی (مثل خروجی Gemini) را به WAV تبدیل می‌کند تا مرورگر پخشش کند */
export function pcmToWav(pcm: Buffer, rate = 24000, channels = 1): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0, "latin1");
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVEfmt ", 8, "latin1");
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36, "latin1");
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

const BASE64_PATHS = ["audio", "data", "audio_base64", "audioContent", "b64_json", "audio.data", "data.0.b64_json", "data.audio", "choices.0.message.audio.data"];

/**
 * پاسخ یک سرویس صدا را به فایل قابل پخش تبدیل می‌کند: خود فایل صوتی، JSON با base64،
 * یا PCM خام (content-type مثل audio/pcm;rate=24000 یا audio/L16).
 */
export function audioFromResponse(buf: Buffer, contentType: string, requested = ""): TtsResult {
  const ct = contentType.toLowerCase();
  // PCM خام سرآیند ندارد و حدس زدنش از چند بایت اول قابل اعتماد نیست (سکوت 0xffff شبیه mp3 است)
  if (requested === "pcm" && !ct.includes("json") && buf.subarray(0, 4).toString("latin1") !== "RIFF") {
    return { audio: pcmToWav(buf, rateOf(ct)), mime: "audio/wav" };
  }
  if (ct.includes("json") || (buf[0] === 0x7b && !sniffMime(buf, "").length)) {
    let data: unknown;
    try {
      data = JSON.parse(buf.toString("utf8"));
    } catch {
      throw new Error("پاسخ سرویس صدا JSON نامعتبر بود");
    }
    for (const path of BASE64_PATHS) {
      const v = getByPath(data, path);
      if (typeof v === "string" && v.length > 100) {
        const m = v.match(/^data:([^;,]+)[^,]*,/);
        const audio = Buffer.from(v.replace(/^data:[^,]+,/, ""), "base64");
        const sniffed = sniffMime(audio, "");
        if (sniffed) return { audio, mime: sniffed };
        const fmt = String(getByPath(data, "format") ?? getByPath(data, "mime_type") ?? m?.[1] ?? "");
        return /pcm|l16|raw/i.test(fmt) || !fmt ? { audio: pcmToWav(audio, rateOf(fmt)), mime: "audio/wav" } : { audio, mime: fmt.includes("/") ? fmt : "audio/mpeg" };
      }
    }
    throw new Error(`پاسخ سرویس صدا فایل صوتی نداشت: ${buf.toString("utf8").slice(0, 200)}`);
  }
  const sniffed = sniffMime(buf, "");
  if (sniffed) return { audio: buf, mime: sniffed };
  if (/pcm|l16|raw/.test(ct)) return { audio: pcmToWav(buf, rateOf(ct)), mime: "audio/wav" };
  return { audio: buf, mime: ct.startsWith("audio/") ? ct.split(";")[0] : "audio/mpeg" };
}

function rateOf(s: string): number {
  const m = s.match(/rate=(\d{4,6})/i);
  return m ? Number(m[1]) : 24000;
}

class HttpTts implements TtsProvider {
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {}
  async synthesize(text: string): Promise<TtsResult> {
    const env = this.cfg;
    const url = env("URL");
    if (!url) throw new Error("نشانی سرویس (URL) تنظیم نشده است");
    const template = env("BODY_TEMPLATE", '{"text":"{{text}}"}');
    // متن را به شکل امن داخل JSON قرار بده
    const escaped = JSON.stringify(text).slice(1, -1);
    const body = template.replace(/\{\{text\}\}/g, escaped);
    const timeout = AbortSignal.timeout(Number(env("TIMEOUT_MS", "20000")) || 20000);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(env) },
      body,
      signal: timeout,
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

    const type = env("RESPONSE_TYPE", "audio");
    if (type === "audio") {
      const buf = Buffer.from(await res.arrayBuffer());
      return { audio: buf, mime: sniffMime(buf, res.headers.get("content-type") ?? "audio/mpeg") };
    }
    const data = await res.json();
    const value = getByPath(data, env("RESPONSE_PATH", "url"));
    if (typeof value !== "string" || !value) throw new Error("پاسخ سرویس TTS فایل صوتی نداشت");
    if (type === "json-base64") {
      const buf = Buffer.from(value.replace(/^data:[^,]+,/, ""), "base64");
      return { audio: buf, mime: sniffMime(buf) };
    }
    const audioRes = await fetch(value, { signal: AbortSignal.timeout(15000) });
    if (!audioRes.ok) throw new Error(`دریافت فایل صوتی TTS ناموفق بود: ${audioRes.status}`);
    const buf = Buffer.from(await audioRes.arrayBuffer());
    return { audio: buf, mime: sniffMime(buf, audioRes.headers.get("content-type") ?? "audio/mpeg") };
  }
}

/** بدنه‌ی /audio/speech ؛ VOICE=- یعنی صدا فرستاده نشود و سرویس صدای پیش‌فرض خودش را بگذارد */
export function openAiSpeechBody(env: Cfg, text: string, format = "mp3"): Record<string, unknown> {
  const voice = env("VOICE", "alloy");
  return {
    model: env("MODEL", "tts-1"),
    ...(voice !== "-" ? { voice } : {}),
    input: text,
    response_format: format,
  };
}

// قالب‌هایی که مرورگر پخش می‌کند، به ترتیب کوچکی فایل
const FORMATS = ["mp3", "opus", "aac", "wav", "pcm", "flac"];

/**
 * سرویس قالب صدا را نپذیرفت («response_format "mp3" is not supported … Supported: pcm, wav.»):
 * قالب بعدی را که خودش گفته برمی‌گرداند، یا null اگر خطا ربطی به قالب نداشت.
 */
export function supportedFormat(errText: string, current: string): string | null {
  if (!/response_format|audio format|output format/i.test(errText)) return null;
  const listed = errText.match(/supported[^:]*:\s*([a-z0-9 ,|/_-]+)/i)?.[1].toLowerCase().split(/[\s,|/]+/) ?? [];
  const pick = FORMATS.find((f) => f !== current && listed.includes(f));
  return pick ?? (current !== "wav" && !listed.length ? "wav" : null);
}

const g = globalThis as { __ttsFormat?: Map<string, string> };
const rememberedFormats = () => (g.__ttsFormat ??= new Map());

/** قالب اول: تنظیم FORMAT، یا قالبی که این مدل قبلاً پذیرفته، یا wav برای Gemini که mp3 نمی‌دهد */
function firstFormat(env: Cfg, key: string, model: string): string {
  return env("FORMAT") || rememberedFormats().get(key) || (/gemini/i.test(model) ? "wav" : "mp3");
}

class OpenAITts implements TtsProvider {
  constructor(
    public id: string,
    public name: string,
    private cfg: Cfg,
  ) {}
  async synthesize(text: string): Promise<TtsResult> {
    const env = this.cfg;
    const base = env("BASE_URL").replace(/\/+$/, "");
    if (!base) throw new Error("نشانی سرویس (BASE_URL) تنظیم نشده است");
    const model = env("MODEL", "tts-1");
    const key = `${base}|${model}`;
    let format = firstFormat(env, key, model);
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${base}/audio/speech`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders(env) },
        body: JSON.stringify(openAiSpeechBody(env, text, format)),
        signal: AbortSignal.timeout(Number(env("TIMEOUT_MS", "20000")) || 20000),
      });
      if (res.ok) return audioFromResponse(Buffer.from(await res.arrayBuffer()), res.headers.get("content-type") ?? "", format);
      const errText = (await res.text()).slice(0, 300);
      // اگر قالب را نپذیرفت، یک بار با قالبی که خودش گفته دوباره می‌فرستد و آن را به خاطر می‌سپارد
      const next = attempt < 2 && res.status >= 400 && res.status < 500 ? supportedFormat(errText, format) : null;
      if (!next) throw new Error(`TTS HTTP ${res.status}: ${errText}`);
      format = next;
      rememberedFormats().set(key, next);
    }
  }
}

export const TTS_PROVIDERS = ["http", "openai"] as const;

export function makeTts(provider: string, id: string, name: string, cfg: Cfg): TtsProvider | null {
  if (provider === "http") return new HttpTts(id, name, cfg);
  if (provider === "openai") return new OpenAITts(id, name, cfg);
  return null;
}
