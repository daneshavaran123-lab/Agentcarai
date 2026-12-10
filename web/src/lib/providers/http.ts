// کمک‌تابع‌های مشترک برای اتصال به سرویس‌های گفتار

export function env(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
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
    const raw = process.env[prefix + name];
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
