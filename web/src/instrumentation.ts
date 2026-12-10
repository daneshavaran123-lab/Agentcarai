// هنگام روشن شدن سرور: ساخت/به‌روزرسانی جدول‌ها، تا خطای اتصال پایگاه داده همان اول در لاگ دیده شود.
// اگر پایگاه داده هنوز در دسترس نباشد، سرور بالا می‌آید و با اولین درخواست دوباره تلاش می‌شود.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.DATABASE_URL) return;
  const { ensureSchema } = await import("./lib/db");
  await ensureSchema().catch(() => {
    /* در lib/db لاگ شده است */
  });
}
