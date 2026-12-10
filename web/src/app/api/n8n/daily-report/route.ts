import { n8nOr401 } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** آمار امروز برای گزارش شبانه‌ی مدیر */
export async function GET(req: Request) {
  const denied = n8nOr401(req);
  if (denied) return denied;
  const [stats, shop] = await Promise.all([
    q1<Record<string, number>>(
      `WITH d AS (SELECT (now() AT TIME ZONE 'Asia/Tehran')::date AS today)
       SELECT
         (SELECT count(*) FROM calls, d WHERE (started_at AT TIME ZONE 'Asia/Tehran')::date = d.today)::int AS calls,
         (SELECT count(*) FROM calls, d WHERE (started_at AT TIME ZONE 'Asia/Tehran')::date = d.today AND interest_level = 'hot')::int AS hot,
         (SELECT count(*) FROM appointments, d WHERE (created_at AT TIME ZONE 'Asia/Tehran')::date = d.today)::int AS booked,
         (SELECT count(*) FROM appointments, d WHERE (scheduled_at AT TIME ZONE 'Asia/Tehran')::date = d.today + 1
             AND status IN ('scheduled', 'confirmed'))::int AS tomorrow,
         (SELECT count(*) FROM car_requests, d WHERE (created_at AT TIME ZONE 'Asia/Tehran')::date = d.today)::int AS leads,
         (SELECT count(*) FROM sell_requests, d WHERE (created_at AT TIME ZONE 'Asia/Tehran')::date = d.today)::int AS sells,
         (SELECT count(*) FROM callback_requests WHERE status = 'open')::int AS open_callbacks`,
    ),
    getShop(),
  ]);
  return Response.json({ shop_name: shop.name, manager_phone: shop.managerPhone, ...(stats ?? {}) });
}
