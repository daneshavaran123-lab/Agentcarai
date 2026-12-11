// دسته‌بندی خطای اتصال پایگاه داده و راهنمای فارسی رفع آن. بدون وابستگی به pg تا در آزمون هم بار شود.

export type DbState = "ok" | "not_configured" | "bad_url" | "unreachable" | "auth_failed" | "no_database" | "ssl" | "schema_error" | "error";

/** نوع خطای اتصال pg، بدون نشانی، نام کاربری یا رمز */
export function classifyDbError(e: unknown): { state: DbState; code?: string } {
  const err = e as { code?: unknown; message?: unknown } | null;
  const code = typeof err?.code === "string" ? err.code : undefined;
  const msg = typeof err?.message === "string" ? err.message.toLowerCase() : "";
  if (code === "ERR_INVALID_URL" || msg.includes("invalid url")) return { state: "bad_url", code: "BAD_URL" };
  if (code === "28P01" || code === "28000") return { state: "auth_failed", code };
  // نشانی بدون رمز: pg پیش از رسیدن به سرور همین را می‌گوید
  if (!code && msg.includes("password must be a string")) return { state: "auth_failed", code: "NO_PASSWORD" };
  if (code === "3D000") return { state: "no_database", code };
  if (code && ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH", "ECONNRESET", "ENETUNREACH"].includes(code)) {
    return { state: "unreachable", code };
  }
  if (msg.includes("timeout") || msg.includes("terminated unexpectedly")) return { state: "unreachable", code: code ?? "TIMEOUT" };
  if (msg.includes("ssl") || msg.includes("certificate") || code?.startsWith("SELF_SIGNED") || code?.startsWith("UNABLE_TO_VERIFY")) {
    return { state: "ssl", code: code ?? "SSL" };
  }
  return { state: "error", code: code ?? "UNKNOWN" };
}

/** راهنمای رفع هر حالت برای مدیر (لیارا) */
export const DB_HELP: Record<DbState, { title: string; fix: string }> = {
  ok: { title: "وصل است", fix: "" },
  not_configured: {
    title: "نشانی پایگاه داده تنظیم نشده",
    fix: "کنسول لیارا ← برنامه ← تنظیمات ← متغیرهای محیطی: DATABASE_URL را با «نشانی شبکه‌ی خصوصی» پایگاه داده (از صفحه‌ی همان پایگاه داده) بگذارید و ذخیره کنید؛ برنامه خودش دوباره راه می‌افتد.",
  },
  unreachable: {
    title: "به پایگاه داده وصل نمی‌شود",
    fix: "برنامه و پایگاه داده باید در یک «شبکه‌ی خصوصی» باشند و DATABASE_URL باید نشانی شبکه‌ی خصوصی باشد (نه نشانی عمومی). روشن بودن پایگاه داده را هم در کنسول ببینید. اگر نشانی را دستی نوشته‌اید، آن را دوباره کامل از کنسول کپی کنید.",
  },
  bad_url: {
    title: "نشانی پایگاه داده درست نوشته نشده",
    fix: "DATABASE_URL باید به شکل postgresql://کاربر:رمز@میزبان:پورت/نام باشد. آن را کامل از صفحه‌ی پایگاه داده در کنسول لیارا کپی کنید؛ اگر رمز را دستی نوشته‌اید و نویسه‌هایی مثل @ یا # دارد، همین خطا پیش می‌آید.",
  },
  auth_failed: {
    title: "نام کاربری یا رمز پایگاه داده اشتباه است",
    fix: "DATABASE_URL را دوباره از صفحه‌ی پایگاه داده در کنسول لیارا کپی کنید (رمز را دستی ننویسید).",
  },
  no_database: {
    title: "نام پایگاه داده پیدا نشد",
    fix: "بخش آخر DATABASE_URL (بعد از / آخر) نام پایگاه داده است؛ در لیارا معمولاً postgres است.",
  },
  ssl: {
    title: "خطای SSL در اتصال",
    fix: "اگر به نشانی شبکه‌ی خصوصی وصل می‌شوید، ‎?sslmode=require را از انتهای DATABASE_URL بردارید؛ برای نشانی عمومی لازم است.",
  },
  schema_error: {
    title: "وصل شد، ولی ساخت جدول‌ها خطا داد",
    fix: "کاربر پایگاه داده باید اجازه‌ی ساخت جدول داشته باشد (کاربر root لیارا دارد). کد خطا را برای پشتیبانی بفرستید.",
  },
  error: {
    title: "خطای ناشناخته در پایگاه داده",
    fix: "کد خطا و زمان را برای پشتیبانی بفرستید؛ لاگ برنامه در کنسول لیارا ← لاگ‌ها است.",
  },
};
