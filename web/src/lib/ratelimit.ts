// محدودیت ساده‌ی تعداد درخواست برای صفحه‌ی عمومی تماس (جلوگیری از سوءاستفاده و هزینه‌ی اضافه)

const buckets = new Map<string, number[]>();

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (buckets.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(key, arr);
    return false;
  }
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (!v.some((t) => now - t < windowMs)) buckets.delete(k);
  }
  return true;
}

/**
 * سقف درخواست در ساعت از متغیر محیطی (مثلاً RATE_LIMIT_STARTS_PER_HOUR)؛ ۰ یعنی بدون محدودیت.
 * اپراتورهای موبایل ایران به خیلی از کاربران یک آی‌پی مشترک می‌دهند؛ اگر مشتری‌ها به سقف خوردند، عدد را بیشتر کنید.
 */
export function hourlyLimit(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/** محدودیت ساعتی با سقف قابل تنظیم (سقف ۰ = بدون محدودیت) */
export function rateLimitHourly(key: string, envName: string, fallback: number): boolean {
  const limit = hourlyLimit(envName, fallback);
  return limit === 0 || rateLimit(key, limit, 60 * 60 * 1000);
}

/**
 * آی‌پی مشتری پشت پراکسی (لیارا، Nginx): آخرین مقدار X-Forwarded-For را پراکسی خودمان اضافه کرده است؛
 * مقدارهای اول را خود درخواست‌دهنده می‌تواند جعل کند.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return forwarded?.at(-1) || req.headers.get("x-real-ip") || "unknown";
}
