import { checkDb } from "@/lib/health";

export const dynamic = "force-dynamic";

/** بررسی سلامت برای بیرون (لیارا، گیت‌هاب): فقط نوع مشکل، بدون نشانی یا رمز. جزئیات: /admin/status */
export async function GET() {
  const db = await checkDb();
  const ok = db.state === "ok";
  return Response.json({ ok, db: db.state }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
