import { adminOr401 } from "@/lib/auth";
import { parseManifest } from "@/lib/eval/manifest";

export const dynamic = "force-dynamic";

/** خواندن فهرست نمونه‌ها (اکسل/CSV) برای جفت کردن با فایل‌های صوتی در مرورگر */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  const f = form?.get("file");
  if (!(f instanceof File) || !f.size) return Response.json({ error: "فایل فهرست لازم است" }, { status: 400 });
  if (f.size > 5 * 1024 * 1024) return Response.json({ error: "فایل فهرست خیلی بزرگ است" }, { status: 413 });
  try {
    const rows = await parseManifest(Buffer.from(await f.arrayBuffer()), f.name);
    return Response.json({ rows: rows.slice(0, 5000) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "فایل خوانده نشد" }, { status: 400 });
  }
}
