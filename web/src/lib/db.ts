import { Pool, types, type QueryResultRow } from "pg";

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
  });

if (process.env.NODE_ENV !== "production") globalForPg.pgPool = pool;

export async function q<T extends QueryResultRow = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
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
