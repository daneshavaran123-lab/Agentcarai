// وضعیت سرور: پایگاه داده و تنظیمات لازم، با توضیح فارسی برای رفع مشکل.
// بیرون (/api/health) فقط نوع مشکل را می‌بیند؛ جزئیات فقط در پنل (/admin/status).

import { ensureSchema, pool } from "./db";
import { classifyDbError, type DbState } from "./db-error";

export { DB_HELP, type DbState } from "./db-error";

export type DbHealth = { state: DbState; ms: number; code?: string };

export async function checkDb(): Promise<DbHealth> {
  const t0 = Date.now();
  if (!process.env.DATABASE_URL?.trim()) return { state: "not_configured", ms: 0 };
  try {
    await pool.query("SELECT 1");
  } catch (e) {
    return { ...classifyDbError(e), ms: Date.now() - t0 };
  }
  try {
    await ensureSchema();
  } catch (e) {
    const { code } = classifyDbError(e);
    return { state: "schema_error", code, ms: Date.now() - t0 };
  }
  return { state: "ok", ms: Date.now() - t0 };
}
