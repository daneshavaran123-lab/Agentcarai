// تبدیل متن به گفتار (صدای ایجنت)
//
// TTS_PROVIDER=http    → هر سرویس ایرانی متن‌به‌گفتار (آریانا، آواشو، ...)
//   TTS_BODY_TEMPLATE  → بدنه‌ی JSON درخواست؛ {{text}} با متن جایگزین می‌شود
//   TTS_RESPONSE_TYPE  → audio (خود فایل صوتی) | json-url (لینک فایل در JSON) | json-base64
//   TTS_RESPONSE_PATH  → مسیر لینک یا base64 در JSON، مثل data.url
// TTS_PROVIDER=openai  → API سازگار با OpenAI (/audio/speech)، مثلاً Piper روی سرور خودتان
// TTS_PROVIDER=none    → بدون صدا (فقط متن نمایش داده می‌شود)

import { authHeaders, env, getByPath } from "./http";

export type TtsResult = { audio: Buffer; mime: string };

export interface TtsProvider {
  name: string;
  synthesize(text: string): Promise<TtsResult>;
}

function sniffMime(buf: Buffer, fallback = "audio/mpeg"): string {
  if (buf.subarray(0, 4).toString("ascii") === "RIFF") return "audio/wav";
  if (buf.subarray(0, 4).toString("ascii") === "OggS") return "audio/ogg";
  if (buf.subarray(0, 3).toString("ascii") === "ID3" || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return "audio/mpeg";
  return fallback;
}

class HttpTts implements TtsProvider {
  name = "http";
  async synthesize(text: string): Promise<TtsResult> {
    const url = env("TTS_URL");
    if (!url) throw new Error("TTS_URL تنظیم نشده است");
    const template = env("TTS_BODY_TEMPLATE", '{"text":"{{text}}"}');
    // متن را به شکل امن داخل JSON قرار بده
    const escaped = JSON.stringify(text).slice(1, -1);
    const body = template.replace(/\{\{text\}\}/g, escaped);
    const timeout = AbortSignal.timeout(Number(env("TTS_TIMEOUT_MS", "20000")));
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders("TTS_") },
      body,
      signal: timeout,
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);

    const type = env("TTS_RESPONSE_TYPE", "audio");
    if (type === "audio") {
      const buf = Buffer.from(await res.arrayBuffer());
      return { audio: buf, mime: sniffMime(buf, res.headers.get("content-type") ?? "audio/mpeg") };
    }
    const data = await res.json();
    const value = getByPath(data, env("TTS_RESPONSE_PATH", "url"));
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

class OpenAITts implements TtsProvider {
  name = "openai";
  async synthesize(text: string): Promise<TtsResult> {
    const base = env("TTS_BASE_URL").replace(/\/+$/, "");
    if (!base) throw new Error("TTS_BASE_URL تنظیم نشده است");
    const res = await fetch(`${base}/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders("TTS_") },
      body: JSON.stringify({
        model: env("TTS_MODEL", "tts-1"),
        voice: env("TTS_VOICE", "alloy"),
        input: text,
        response_format: "mp3",
      }),
      signal: AbortSignal.timeout(Number(env("TTS_TIMEOUT_MS", "20000"))),
    });
    if (!res.ok) throw new Error(`TTS HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const buf = Buffer.from(await res.arrayBuffer());
    return { audio: buf, mime: sniffMime(buf) };
  }
}

export function getTts(): TtsProvider | null {
  const p = env("TTS_PROVIDER", "none");
  if (p === "http") return new HttpTts();
  if (p === "openai") return new OpenAITts();
  return null;
}
