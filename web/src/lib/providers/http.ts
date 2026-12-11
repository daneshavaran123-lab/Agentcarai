// کمک‌تابع‌های مشترک برای اتصال به سرویس‌های گفتار

/**
 * سرویس آماده: با یک متغیر، مدل زبانی و گفتار به متن خودشان تنظیم می‌شوند.
 * DITFA_API_KEY=… ⇒ مدل زبانی ditfa/fa-live-v1 و گفتار به متن whisper-1 از gateway.ditfa.com
 * هر متغیر LLM_* / STT_* / TTS_* که صریح گذاشته شود بر این‌ها مقدم است؛ موتورهای پنل هم همین‌طور.
 * اختیاری: DITFA_BASE_URL ، DITFA_LLM_MODEL ، DITFA_STT_MODEL (off = بدون گفتار) ، DITFA_TTS_MODEL و DITFA_TTS_VOICE
 */
function presetValue(name: string): string | undefined {
  const key = process.env.DITFA_API_KEY?.trim();
  if (!key) return undefined;
  const d = (n: string, fallback: string) => process.env[n]?.trim() || fallback;
  const base = d("DITFA_BASE_URL", "https://gateway.ditfa.com/v1");
  const sttModel = d("DITFA_STT_MODEL", "whisper-1");
  const ttsModel = d("DITFA_TTS_MODEL", "");
  const values: Record<string, string> = {
    LLM_PROVIDER: "openai",
    LLM_BASE_URL: base,
    LLM_MODEL: d("DITFA_LLM_MODEL", "ditfa/fa-live-v1"),
    LLM_API_KEY: key,
    LLM_TOOL_MODE: "json",
    ...(sttModel !== "off"
      ? { STT_PROVIDER: "openai", STT_BASE_URL: base, STT_MODEL: sttModel, STT_API_KEY: key }
      : {}),
    ...(ttsModel
      ? { TTS_PROVIDER: "openai", TTS_BASE_URL: base, TTS_MODEL: ttsModel, TTS_VOICE: d("DITFA_TTS_VOICE", "alloy"), TTS_API_KEY: key }
      : {}),
  };
  return values[name];
}

export function env(name: string, fallback = ""): string {
  return process.env[name]?.trim() || presetValue(name) || fallback;
}

/** مقدار یک مسیر مثل «data.result.text» یا «choices.0.text» را از JSON برمی‌گرداند */
export function getByPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc == null || typeof acc !== "object") return undefined;
    return (acc as Record<string, unknown>)[key];
  }, obj);
}

/** خواندن تنظیم یک سرویس: از متغیر محیطی (با پیشوند) یا از تنظیمات پنل */
export type Cfg = (name: string, fallback?: string) => string;

/** تنظیم از متغیرهای محیطی با پیشوند، مثلاً envCfg("STT_")("URL") = STT_URL */
export function envCfg(prefix: string): Cfg {
  return (name, fallback = "") => {
    const raw = process.env[prefix + name] ?? presetValue(prefix + name);
    if (raw === undefined) return fallback;
    const v = raw.trim();
    // «STT_AUTH_PREFIX=» (خالی) یعنی بدون پیشوند
    if (!v && name === "AUTH_PREFIX") return "-";
    return v || fallback;
  };
}

/** هدر احراز هویت از API_KEY ، AUTH_HEADER و AUTH_PREFIX (مقدار «-» = بدون پیشوند) */
export function authHeaders(cfg: Cfg): Record<string, string> {
  const key = cfg("API_KEY");
  if (!key) return {};
  const header = cfg("AUTH_HEADER", "Authorization");
  const prefix = cfg("AUTH_PREFIX") || (header.toLowerCase() === "authorization" ? "Bearer" : "");
  return { [header]: prefix && prefix !== "-" ? `${prefix} ${key}` : key };
}

/** فیلدهای اضافه به صورت JSON، مثل {"model":"default","language":"fa"} */
export function extraFields(cfg: Cfg, name: string): Record<string, string> {
  const raw = cfg(name);
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, String(v)]));
  } catch {
    console.warn(`${name} یک JSON معتبر نیست`);
    return {};
  }
}
