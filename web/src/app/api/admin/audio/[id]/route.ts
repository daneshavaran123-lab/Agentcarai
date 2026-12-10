import { adminOr401 } from "@/lib/auth";
import { q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

/** صدای ذخیره‌شده‌ی یک پیام مشتری (فقط مدیر) */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response("not found", { status: 404 });
  const row = await q1<{ mime: string; data: Buffer }>("SELECT mime, data FROM call_audio WHERE id = $1", [id]);
  if (!row) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: { "Content-Type": row.mime, "Cache-Control": "private, max-age=3600", "Content-Length": String(row.data.length) },
  });
}
