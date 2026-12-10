import { q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

/** تصویر آواتار؛ هر بارگذاری شناسه‌ی تازه می‌گیرد، پس می‌توان طولانی کش کرد */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,12}$/.test(id)) return new Response("not found", { status: 404 });
  const row = await q1<{ mime: string; data: Buffer }>(
    "SELECT mime, data FROM assets WHERE id = $1 AND kind = 'avatar'",
    [Number(id)],
  );
  if (!row) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: {
      "Content-Type": row.mime,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
}
