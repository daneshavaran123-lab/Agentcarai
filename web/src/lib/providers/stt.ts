// تبدیل گفتار به متن (گوش ایجنت)
//
// STT_PROVIDER=http    → هر سرویس ایرانی که فایل صوتی را با multipart می‌گیرد (مثل آوانگار)
// STT_PROVIDER=openai  → API سازگار با OpenAI (/audio/transcriptions)، مثلاً Whisper روی سرور خودتان
// STT_PROVIDER=none    → بدون گفتار؛ فقط حالت نوشتاری

import { authHeaders, env, extraFields, getByPath } from "./http";

export interface SttProvider {
  name: string;
  transcribe(audio: Buffer, mime: string, filename?: string): Promise<string>;
}

class HttpStt implements SttProvider {
  name = "http";
  async transcribe(audio: Buffer, mime: string, filename = "audio.wav"): Promise<string> {
    const url = env("STT_URL");
    if (!url) throw new Error("STT_URL تنظیم نشده است");
    const form = new FormData();
    form.append(env("STT_FILE_FIELD", "file"), new Blob([new Uint8Array(audio)], { type: mime }), filename);
    for (const [k, v] of Object.entries(extraFields("STT_EXTRA_FIELDS"))) form.append(k, v);
    const res = await fetch(url, {
      method: "POST",
      headers: authHeaders("STT_"),
      body: form,
      signal: AbortSignal.timeout(Number(env("STT_TIMEOUT_MS", "20000"))),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${text.slice(0, 300)}`);
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      return text.trim();
    }
    const value = getByPath(data, env("STT_RESPONSE_PATH", "text"));
    return typeof value === "string" ? value.trim() : "";
  }
}

class OpenAIStt implements SttProvider {
  name = "openai";
  async transcribe(audio: Buffer, mime: string, filename = "audio.wav"): Promise<string> {
    const base = env("STT_BASE_URL").replace(/\/+$/, "");
    if (!base) throw new Error("STT_BASE_URL تنظیم نشده است");
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(audio)], { type: mime }), filename);
    form.append("model", env("STT_MODEL", "whisper-1"));
    form.append("language", "fa");
    const res = await fetch(`${base}/audio/transcriptions`, {
      method: "POST",
      headers: authHeaders("STT_"),
      body: form,
      signal: AbortSignal.timeout(Number(env("STT_TIMEOUT_MS", "20000"))),
    });
    if (!res.ok) throw new Error(`STT HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = await res.json();
    return String(data?.text ?? "").trim();
  }
}

export function getStt(): SttProvider | null {
  const p = env("STT_PROVIDER", "none");
  if (p === "http") return new HttpStt();
  if (p === "openai") return new OpenAIStt();
  return null;
}
