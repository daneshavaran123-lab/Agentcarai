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

/** هدر احراز هویت را از متغیرهای محیطی با پیشوند داده‌شده می‌سازد (مثلاً STT_ یا TTS_) */
export function authHeaders(prefix: string): Record<string, string> {
  const key = env(`${prefix}API_KEY`);
  if (!key) return {};
  const header = env(`${prefix}AUTH_HEADER`, "Authorization");
  // پیش‌فرض: «Bearer» فقط برای هدر Authorization؛ برای بدون پیشوند مقدار خالی بگذارید
  const raw = process.env[`${prefix}AUTH_PREFIX`];
  const valuePrefix = raw !== undefined ? raw.trim() : header.toLowerCase() === "authorization" ? "Bearer" : "";
  return { [header]: valuePrefix ? `${valuePrefix} ${key}` : key };
}

/** فیلدهای اضافه به صورت JSON در متغیر محیطی، مثل {"model":"default","language":"fa"} */
export function extraFields(name: string): Record<string, string> {
  const raw = env(name);
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, String(v)]));
  } catch {
    console.warn(`${name} یک JSON معتبر نیست`);
    return {};
  }
}
