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
 * آی‌پی مشتری پشت پراکسی (لیارا، Nginx): آخرین مقدار X-Forwarded-For را پراکسی خودمان اضافه کرده است؛
 * مقدارهای اول را خود درخواست‌دهنده می‌تواند جعل کند.
 */
export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean);
  return forwarded?.at(-1) || req.headers.get("x-real-ip") || "unknown";
}
