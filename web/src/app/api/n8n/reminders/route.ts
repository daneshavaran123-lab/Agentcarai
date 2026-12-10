import { n8nOr401 } from "@/lib/auth";
import { q } from "@/lib/db";
import { APPT_KIND } from "@/lib/labels";
import { toFaDigits } from "@/lib/persian";
import { getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** وقت‌هایی که بین ۴۵ دقیقه تا ۳ ساعت دیگر هستند و هنوز یادآوری نگرفته‌اند */
export async function GET(req: Request) {
  const denied = n8nOr401(req);
  if (denied) return denied;
  const [rows, shop] = await Promise.all([
    q<{ id: number; kind: string; call_id: string | null; name: string | null; phone: string; time: string }>(
      `SELECT a.id, a.kind, a.call_id::text AS call_id, cu.name, cu.phone,
              to_char(a.scheduled_at AT TIME ZONE 'Asia/Tehran', 'HH24:MI') AS time
         FROM appointments a JOIN customers cu ON cu.id = a.customer_id
        WHERE a.status IN ('scheduled', 'confirmed') AND a.reminder_sent_at IS NULL AND cu.phone IS NOT NULL
          AND a.scheduled_at BETWEEN now() + interval '45 minutes' AND now() + interval '3 hours'
          AND a.created_at < now() - interval '30 minutes'
        ORDER BY a.scheduled_at LIMIT 50`,
    ),
    getShop(),
  ]);
  return Response.json({
    shop: { name: shop.name, address: shop.address, phone: shop.phone },
    items: rows.map((r) => ({
      appointment_id: r.id,
      kind: r.kind,
      kind_fa: APPT_KIND[r.kind] ?? "بازدید",
      name: r.name,
      phone: r.phone,
      time_fa: toFaDigits(r.time),
      call_id: r.call_id ?? "",
    })),
  });
}
