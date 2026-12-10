import type { Pool } from "pg";
import { MIGRATIONS, SAMPLE_CARS_SQL, SAMPLE_SPECS_SQL } from "./migrations";

// شماره‌ی دلخواه برای قفل مشورتی؛ اگر چند نسخه‌ی برنامه هم‌زمان بالا بیایند، فقط یکی مهاجرت می‌کند
const LOCK_ID = 7_301_405;

/** ساختار پایگاه داده را می‌سازد یا به‌روز می‌کند (برای لیارا و هر جای دیگر بدون اجرای دستی SQL) */
export async function runMigrations(pool: Pool): Promise<void> {
  if (process.env.DB_AUTO_MIGRATE === "false") return;
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await client.query<{ id: string }>("SELECT id FROM schema_migrations");
    const done = new Set(rows.map((r) => r.id));
    for (const m of MIGRATIONS) {
      if (done.has(m.id)) continue;
      try {
        await client.query("BEGIN");
        await client.query(m.sql);
        await client.query("INSERT INTO schema_migrations (id) VALUES ($1)", [m.id]);
        await client.query("COMMIT");
        console.log(`[db] migration ${m.id} applied`);
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw new Error(`migration ${m.id} failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (process.env.SEED_SAMPLE_CARS === "true") {
      const { rows: c } = await client.query<{ n: string }>("SELECT count(*) AS n FROM cars");
      if (Number(c[0]?.n ?? 0) === 0) {
        await client.query(SAMPLE_CARS_SQL);
        console.log("[db] sample cars inserted");
      }
      // مشخصات نمونه فقط کنار خودروهای نمونه (نه کنار موجودی واقعی نمایشگاه)
      const { rows: s } = await client.query<{ specs: string; samples: string }>(
        "SELECT (SELECT count(*) FROM car_specs) AS specs, (SELECT count(*) FROM cars WHERE description = 'نمونه') AS samples",
      );
      if (Number(s[0]?.specs ?? 0) === 0 && Number(s[0]?.samples ?? 0) > 0) {
        await client.query(SAMPLE_SPECS_SQL);
        console.log("[db] sample model specs inserted");
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]).catch(() => {});
    client.release();
  }
}
