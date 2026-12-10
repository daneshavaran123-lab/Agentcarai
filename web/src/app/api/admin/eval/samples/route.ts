import { adminOr401 } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { normalizeUpload } from "@/lib/eval/audio";

export const dynamic = "force-dynamic";

type Meta = { reference?: string; car?: string; tags?: string };

/**
 * افزودن نمونه‌ی آزمون.
 * multipart: audio (یک یا چند فایل) + meta (JSON: آرایه‌ای هم‌ترتیب با فایل‌ها: {reference, car, tags})
 *            + source (upload | recording)
 */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const form = await req.formData().catch(() => null);
  if (!form) return Response.json({ error: "فرم نامعتبر" }, { status: 400 });
  const files = form.getAll("audio").filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return Response.json({ error: "فایل صوتی لازم است" }, { status: 400 });
  if (files.length > 20) return Response.json({ error: "در هر درخواست حداکثر ۲۰ فایل" }, { status: 400 });
  let meta: Meta[] = [];
  try {
    meta = JSON.parse(String(form.get("meta") ?? "[]"));
  } catch {
    return Response.json({ error: "meta نامعتبر" }, { status: 400 });
  }
  const source = form.get("source") === "recording" ? "recording" : "upload";
  const out: { id: number; name: string; converted: boolean; durationMs: number | null }[] = [];
  const errors: { name: string; error: string }[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.size > 15 * 1024 * 1024) {
      errors.push({ name: f.name, error: "بزرگ‌تر از ۱۵ مگابایت" });
      continue;
    }
    const m = meta[i] ?? {};
    const norm = await normalizeUpload(Buffer.from(await f.arrayBuffer()), f.type, f.name);
    const row = await q1<{ id: number }>(
      `INSERT INTO eval_samples (audio, mime, duration_ms, reference, expected_car, tags, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        norm.data,
        norm.mime,
        norm.durationMs,
        String(m.reference ?? "").trim().slice(0, 1000),
        String(m.car ?? "").trim().slice(0, 80) || null,
        String(m.tags ?? "").trim().slice(0, 200) || null,
        source,
      ],
    );
    if (row) out.push({ id: row.id, name: f.name, converted: norm.mime === "audio/wav" && !/wav/i.test(f.type + f.name), durationMs: norm.durationMs });
  }
  return Response.json({ ok: true, added: out, errors });
}
