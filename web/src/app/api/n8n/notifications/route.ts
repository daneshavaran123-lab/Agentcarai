import { n8nOr401 } from "@/lib/auth";
import { q } from "@/lib/db";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/** n8n بعد از هر پیامک (ارسال‌شده، ناموفق یا dry_run) اینجا گزارش می‌دهد */
export async function POST(req: Request) {
  const denied = n8nOr401(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || !b.kind) return Response.json({ error: "bad request" }, { status: 400 });
  const status = ["sent", "failed", "dry_run"].includes(String(b.status)) ? String(b.status) : "sent";
  const callId = typeof b.call_id === "string" && UUID.test(b.call_id) ? b.call_id : null;
  const row = await q<{ id: number }>(
    `INSERT INTO notifications (kind, channel, recipient, message, status, provider_response, call_id)
     VALUES ($1, $2, $3, $4, $5, $6, (SELECT id FROM calls WHERE id = $7::uuid)) RETURNING id`,
    [
      String(b.kind).slice(0, 50),
      String(b.channel ?? "sms").slice(0, 20),
      b.to ? String(b.to).slice(0, 30) : null,
      b.message ? String(b.message).slice(0, 2000) : null,
      status,
      JSON.stringify(b.provider_response ?? {}),
      callId,
    ],
  );
  // یادآوری فقط یک بار برای هر وقت
  const appointmentId = Number(b.appointment_id);
  if (b.kind === "appointment_reminder" && Number.isInteger(appointmentId) && appointmentId > 0) {
    await q("UPDATE appointments SET reminder_sent_at = now() WHERE id = $1", [appointmentId]);
  }
  return Response.json({ ok: true, id: row[0]?.id });
}
