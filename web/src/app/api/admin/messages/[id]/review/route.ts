import { adminOr401 } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { addPronunciation } from "@/lib/cars/names";

export const dynamic = "force-dynamic";

/**
 * اصلاح متن یک پیام مشتری توسط مدیر.
 * { text, car?, addSample?, pronunciation? }
 * - addSample: صدای این پیام با متن درست به نمونه‌های «آزمون گفتار» اضافه می‌شود
 * - pronunciation: آنچه موتور شنید، به‌عنوان تلفظ دیگرِ car در «نام خودروها» ثبت می‌شود
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return Response.json({ error: "شناسه نامعتبر" }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as { text?: string; car?: string; addSample?: boolean; pronunciation?: string };
  const text = (body.text ?? "").trim().slice(0, 1000);
  const car = (body.car ?? "").trim().slice(0, 80) || null;
  const msg = await q1<{ id: number; audio_id: number | null; role: string }>(
    "SELECT id, audio_id, role FROM call_messages WHERE id = $1",
    [id],
  );
  if (!msg || msg.role !== "user") return Response.json({ error: "پیام پیدا نشد" }, { status: 404 });
  if (!text) return Response.json({ error: "متن درست را بنویسید" }, { status: 400 });

  await q("UPDATE call_messages SET corrected_text = $2, corrected_car = $3, reviewed_at = now() WHERE id = $1", [id, text, car]);

  let sampleId: number | null = null;
  if (body.addSample) {
    if (!msg.audio_id) return Response.json({ error: "صدای این پیام ذخیره نشده است" }, { status: 400 });
    const existing = await q1<{ id: number }>("SELECT id FROM eval_samples WHERE message_id = $1", [id]);
    if (existing) {
      await q("UPDATE eval_samples SET reference = $2, expected_car = $3 WHERE id = $1", [existing.id, text, car]);
      sampleId = existing.id;
    } else {
      const row = await q1<{ id: number }>(
        `INSERT INTO eval_samples (audio, mime, reference, expected_car, tags, source, message_id)
         SELECT data, mime, $2, $3, 'تماس واقعی', 'call', $1 FROM call_audio WHERE id = $4 RETURNING id`,
        [id, text, car, msg.audio_id],
      );
      sampleId = row?.id ?? null;
    }
  }
  let pronunciationAdded = false;
  if (car && body.pronunciation?.trim()) pronunciationAdded = await addPronunciation(car, body.pronunciation);
  return Response.json({ ok: true, sampleId, pronunciationAdded });
}
