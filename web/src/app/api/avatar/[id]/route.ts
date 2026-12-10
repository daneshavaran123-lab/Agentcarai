import { parseRange } from "@/lib/avatar";
import { q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

const COMMON = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'",
  "Accept-Ranges": "bytes",
};

/**
 * تصویر یا ویدئوی آواتار؛ هر بارگذاری شناسه‌ی تازه می‌گیرد، پس می‌توان طولانی کش کرد.
 * درخواست بازه‌ای (Range) را هم جواب می‌دهد چون سافاری آیفون ویدئو را تکه‌تکه می‌خواهد.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,12}$/.test(id)) return new Response("not found", { status: 404 });
  const meta = await q1<{ mime: string; size: number }>(
    "SELECT mime, octet_length(data)::int AS size FROM assets WHERE id = $1 AND kind = 'avatar'",
    [Number(id)],
  );
  if (!meta) return new Response("not found", { status: 404 });

  const range = parseRange(req.headers.get("range"), meta.size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...COMMON, "Content-Range": `bytes */${meta.size}` } });
  }
  if (range) {
    const length = range.end - range.start + 1;
    // فقط همان تکه از پایگاه داده خوانده می‌شود (substring در bytea از ۱ شمرده می‌شود)
    const row = await q1<{ part: Buffer }>(
      "SELECT substring(data FROM $2 FOR $3) AS part FROM assets WHERE id = $1 AND kind = 'avatar'",
      [Number(id), range.start + 1, length],
    );
    if (!row) return new Response("not found", { status: 404 });
    return new Response(new Uint8Array(row.part), {
      status: 206,
      headers: {
        ...COMMON,
        "Content-Type": meta.mime,
        "Content-Length": String(row.part.length),
        "Content-Range": `bytes ${range.start}-${range.start + row.part.length - 1}/${meta.size}`,
      },
    });
  }

  const row = await q1<{ data: Buffer }>("SELECT data FROM assets WHERE id = $1 AND kind = 'avatar'", [Number(id)]);
  if (!row) return new Response("not found", { status: 404 });
  return new Response(new Uint8Array(row.data), {
    headers: { ...COMMON, "Content-Type": meta.mime, "Content-Length": String(row.data.length) },
  });
}
