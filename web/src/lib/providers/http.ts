// کمک‌تابع‌های مشترک برای اتصال به سرویس‌های گفتار

const d = (n: string, fallback: string) => process.env[n]?.trim() || fallback;

/** مدل پیش‌فرض هوش مصنوعی لیارا، هم برای گفت‌وگو و هم برای شنیدن صدا */
export const LIARA_DEFAULT_MODEL = "google/gemini-3-flash-preview";

/**
 * هوش مصنوعی لیارا با دو متغیر: LIARA_AI_URL (نشانی پایه از پنل لیارا) و LIARA_AI_KEY (کلید).
 * ⇒ مدل زبانی و گفتار به متن (همان مدل، صدا را مستقیم می‌شنود) از همان سرویس.
 * اختیاری: LIARA_AI_MODEL ، LIARA_STT_MODEL (off = بدون گفتار؛ آن‌وقت اگر DITFA_API_KEY باشد ویسپر دیتفا)
 * و LIARA_AI_REASONING (مثلاً low برای پاسخ سریع‌تر، اگر سرویس پشتیبانی کند).
 */
/** نشانی پایه و کلید هوش مصنوعی لیارا (فقط سمت سرور) */
export function liaraConnection(): { base: string; key: string } | null {
  const key = process.env.LIARA_AI_KEY?.trim();
  const url = process.env.LIARA_AI_URL?.trim();
  if (!key || !url) return null;
  return { base: url.replace(/\/+$/, "").replace(/\/(chat\/completions|audio\/speech)$/, ""), key };
}

function liaraPreset(): Record<string, string> | null {
  const conn = liaraConnection();
  if (!conn) return null;
  const { base, key } = conn;
  const model = d("LIARA_AI_MODEL", LIARA_DEFAULT_MODEL);
  const sttModel = d("LIARA_STT_MODEL", model);
  // پیش‌فرض: فکر کم برای جواب سریع‌تر، و کمترین فکر برای شنیدن صدا؛ off = هیچ‌کدام فرستاده نشود
  const reasoning = d("LIARA_AI_REASONING", "low");
  const sttReasoning = d("LIARA_STT_REASONING", reasoning === "off" ? "off" : "minimal");
  return {
    LLM_PROVIDER: "openai",
    LLM_BASE_URL: base,
    LLM_MODEL: model,
    LLM_API_KEY: key,
    LLM_TOOL_MODE: "json",
    // مدل‌های «فکرکننده» توکن فکر را هم از همین سقف کم می‌کنند؛ سقف کم یعنی پاسخ خالی
    LLM_MAX_TOKENS: "4000",
    ...(reasoning !== "off" ? { LLM_REASONING_EFFORT: reasoning } : {}),
    ...(sttModel !== "off"
      ? {
          STT_PROVIDER: "chat",
          STT_BASE_URL: base,
          STT_MODEL: sttModel,
          STT_API_KEY: key,
          ...(sttReasoning !== "off" ? { STT_REASONING_EFFORT: sttReasoning } : {}),
        }
      : {}),
  };
}

/**
 * دیتفا با یک متغیر: DITFA_API_KEY=… ⇒ مدل زبانی ditfa/fa-live-v1 و گفتار به متن whisper-1 از gateway.ditfa.com
 * اختیاری: DITFA_BASE_URL ، DITFA_LLM_MODEL ، DITFA_STT_MODEL (off = بدون گفتار) ، DITFA_TTS_MODEL و DITFA_TTS_VOICE
 */
function ditfaPreset(): Record<string, string> | null {
  const key = process.env.DITFA_API_KEY?.trim();
  if (!key) return null;
  const base = d("DITFA_BASE_URL", "https://gateway.ditfa.com/v1");
  const sttModel = d("DITFA_STT_MODEL", "whisper-1");
  const ttsModel = d("DITFA_TTS_MODEL", "");
  return {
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
}

/**
 * سرویس‌های آماده: هر متغیر LLM_* / STT_* / TTS_* که صریح گذاشته شود بر این‌ها مقدم است؛ موتورهای پنل هم همین‌طور.
 * اگر هر دو باشند، هر بخش (مدل زبانی / گفتار به متن / صدا) اول از لیارا و اگر لیارا نداشت از دیتفا می‌آید.
 * هر بخش کامل از یک سرویس می‌آید تا نشانی یکی و کلید دیگری قاطی نشوند.
 */
function presetValue(name: string): string | undefined {
  const part = name.split("_")[0] + "_";
  for (const p of [liaraPreset(), ditfaPreset()]) {
    if (p && (part + "PROVIDER") in p) return p[name];
  }
  return undefined;
}

/** کدام سرویس آماده فعال است (برای صفحه‌ی وضعیت) */
export function presetInfo(): { liara: "ok" | "no_url" | "no_key" | null; ditfa: boolean } {
  const k = Boolean(process.env.LIARA_AI_KEY?.trim());
  const u = Boolean(process.env.LIARA_AI_URL?.trim());
  return { liara: k && u ? "ok" : k ? "no_url" : u ? "no_key" : null, ditfa: Boolean(process.env.DITFA_API_KEY?.trim()) };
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

/** متن پیام: رشته، یا آرایه‌ای از بخش‌ها ({type:"text", text}) که بعضی درگاه‌ها برمی‌گردانند */
export function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((p) => (typeof p === "string" ? p : p && typeof p === "object" && typeof (p as { text?: unknown }).text === "string" ? (p as { text: string }).text : ""))
    .join("");
}

// بعضی درگاه‌ها reasoning_effort را نمی‌شناسند و خطای ۴۰۰ می‌دهند؛ آن‌وقت برای همان نشانی و مدل دیگر فرستاده نمی‌شود
const g = globalThis as unknown as { __noReasoning?: Set<string> };
const noReasoning = (g.__noReasoning ??= new Set<string>());

/** میزان فکری که باید فرستاده شود، یا خالی اگر این نشانی و مدل آن را نپذیرفته‌اند */
export function reasoningFor(base: string, model: string, effort: string): string {
  return effort && effort !== "off" && !noReasoning.has(`${base}|${model}`) ? effort : "";
}

/**
 * درخواستی که reasoning_effort داشت با خطای ۴۰۰ یا ۴۲۲ رد شد: برای این نشانی و مدل خاموشش می‌کند و true برمی‌گرداند
 * (یعنی یک بار بدون آن دوباره بفرست). متن خطای درگاه‌ها یکسان نیست، برای همین فقط به کد نگاه می‌شود.
 */
export function rejectedReasoning(base: string, model: string, status: number): boolean {
  if (status !== 400 && status !== 422) return false;
  noReasoning.add(`${base}|${model}`);
  return true;
}
