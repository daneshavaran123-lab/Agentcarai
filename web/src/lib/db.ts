import { Pool, types, type PoolClient, type QueryResultRow } from "pg";
import { runMigrations } from "./schema/migrate";

// bigint (int8) و numeric را به عدد جاوااسکریپت تبدیل کن (قیمت‌ها زیر 2^53 هستند)
types.setTypeParser(20, (v) => Number(v));
types.setTypeParser(1700, (v) => Number(v));
// آرایه‌ی bigint (مثل array_agg(id)) هم عدد برگردد، نه رشته
const INT8_ARRAY = 1016 as Parameters<typeof types.getTypeParser>[0];
const parseInt8Array = types.getTypeParser(INT8_ARRAY);
types.setTypeParser(INT8_ARRAY, (v: string) =>
  (parseInt8Array(v) as (string | null)[]).map((x) => (x === null ? null : Number(x))),
);

const globalForPg = globalThis as unknown as { pgPool?: Pool };

export const pool =
  globalForPg.pgPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
    connectionTimeoutMillis: 10_000,
  });

if (process.env.NODE_ENV !== "production") globalForPg.pgPool = pool;

// ساختار پایگاه داده پیش از اولین کوئری ساخته/به‌روز می‌شود
let schemaReady: Promise<void> | null = null;
export function ensureSchema(): Promise<void> {
  schemaReady ??= runMigrations(pool).catch((e) => {
    schemaReady = null; // دفعه‌ی بعد دوباره تلاش کن
    console.error("[db]", e instanceof Error ? e.message : e);
    throw e;
  });
  return schemaReady;
}

/** یک اتصال اختصاصی (برای تراکنش)؛ حتماً آزاد می‌شود */
export async function withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await pool.connect();
  try {
    return await fn(client);
  } finally {
    client.release();
  }
}

export async function q<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ensureSchema();
  const res = await pool.query<T>(text, params);
  return res.rows;
}

export async function q1<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}
