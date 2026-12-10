import Link from "next/link";
import { Badge, Empty, PageHeader, Section, StatCard, TableWrap } from "@/components/ui";
import { closeStaleCalls } from "@/lib/agent/run";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { APPT_KIND, INTEREST, OUTCOME, channelLabel } from "@/lib/labels";
import { formatPhone, toFaDigits } from "@/lib/persian";

type Stats = {
  calls_today: number;
  calls_week: number;
  new_customers_week: number;
  appts_upcoming: number;
  callbacks_open: number;
  sell_new: number;
  leads_open: number;
  cars_available: number;
  hot_week: number;
};

export default async function Dashboard() {
  await requireAdmin();
  await closeStaleCalls();
  const s = (await q1<Stats>(`
    SELECT
      (SELECT count(*)::int FROM calls WHERE started_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'Asia/Tehran') AS calls_today,
      (SELECT count(*)::int FROM calls WHERE started_at >= now() - interval '7 days') AS calls_week,
      (SELECT count(*)::int FROM customers WHERE created_at >= now() - interval '7 days') AS new_customers_week,
      (SELECT count(*)::int FROM appointments WHERE scheduled_at >= now() AND status IN ('scheduled','confirmed')) AS appts_upcoming,
      (SELECT count(*)::int FROM callback_requests WHERE status = 'open') AS callbacks_open,
      (SELECT count(*)::int FROM sell_requests WHERE status = 'new') AS sell_new,
      (SELECT count(*)::int FROM car_requests WHERE status IN ('open','matched')) AS leads_open,
      (SELECT count(*)::int FROM cars WHERE status = 'available') AS cars_available,
      (SELECT count(*)::int FROM calls WHERE interest_level = 'hot' AND started_at >= now() - interval '7 days') AS hot_week
  `))!;

  const [calls, appts, callbacks] = await Promise.all([
    q<{
      id: string;
      started_at: string;
      channel: string;
      source: string | null;
      caller_number: string | null;
      name: string | null;
      phone: string | null;
      outcome: string | null;
      interest_level: string | null;
      summary: string | null;
      status: string;
    }>(`SELECT c.id, c.started_at, c.channel, c.source, c.caller_number, cu.name, cu.phone, c.outcome, c.interest_level, c.summary, c.status
          FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id
         ORDER BY c.started_at DESC LIMIT 8`),
    q<{ id: number; scheduled_at: string; kind: string; name: string | null; phone: string | null; car: string | null }>(
      `SELECT a.id, a.scheduled_at, a.kind, cu.name, cu.phone, cr.brand || ' ' || cr.model AS car
         FROM appointments a LEFT JOIN customers cu ON cu.id = a.customer_id LEFT JOIN cars cr ON cr.id = a.car_id
        WHERE a.scheduled_at >= now() - interval '1 hour' AND a.status IN ('scheduled','confirmed')
        ORDER BY a.scheduled_at LIMIT 6`,
    ),
    q<{ id: number; reason: string | null; priority: string; name: string | null; phone: string | null; created_at: string }>(
      `SELECT cb.id, cb.reason, cb.priority, cu.name, cu.phone, cb.created_at
         FROM callback_requests cb LEFT JOIN customers cu ON cu.id = cb.customer_id
        WHERE cb.status = 'open' ORDER BY cb.priority = 'urgent' DESC, cb.created_at LIMIT 6`,
    ),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="داشبورد" description="خلاصه‌ی فعالیت منشی هوشمند" />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="تماس‌های امروز" value={toFaDigits(s.calls_today)} hint={`${toFaDigits(s.calls_week)} تماس در ۷ روز`} href="/admin/calls" />
        <StatCard label="مشتری داغ (۷ روز)" value={toFaDigits(s.hot_week)} hint={`${toFaDigits(s.new_customers_week)} مشتری جدید`} href="/admin/customers" />
        <StatCard label="وقت‌های پیش رو" value={toFaDigits(s.appts_upcoming)} href="/admin/appointments" />
        <StatCard label="درخواست تماس باز" value={toFaDigits(s.callbacks_open)} href="/admin/callbacks" />
        <StatCard label="درخواست خرید باز" value={toFaDigits(s.leads_open)} href="/admin/leads" />
        <StatCard label="فروش / معاوضه‌ی جدید" value={toFaDigits(s.sell_new)} href="/admin/sell" />
        <StatCard label="خودروی موجود" value={toFaDigits(s.cars_available)} href="/admin/inventory" />
        <StatCard label="تست منشی" value="📞" hint="تماس آزمایشی از مرورگر" href="/call" />
      </div>

      <Section title="آخرین تماس‌ها" actions={<Link className="text-sm text-brand-600" href="/admin/calls">همه‌ی تماس‌ها</Link>}>
        {calls.length === 0 ? (
          <Empty>هنوز تماسی ثبت نشده. از «تست تماس» شروع کنید.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>تماس‌گیرنده</th>
                  <th>کانال</th>
                  <th>نتیجه</th>
                  <th>علاقه</th>
                  <th>خلاصه</th>
                </tr>
              </thead>
              <tbody>
                {calls.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td className="whitespace-nowrap">
                      <Link className="text-brand-600" href={`/admin/calls/${c.id}`}>
                        {jalaliDateTimeShort(c.started_at)}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap">
                      <div>{c.name ?? "—"}</div>
                      <div className="ltr text-xs text-gray-500">{formatPhone(c.phone ?? c.caller_number)}</div>
                    </td>
                    <td><Badge value={channelLabel(c.channel, c.source)} tone="gray" /></td>
                    <td>{c.status === "active" ? <Badge value="در حال مکالمه" tone="green" /> : <Badge value={c.outcome} labels={OUTCOME} />}</td>
                    <td><Badge value={c.interest_level} labels={INTEREST} /></td>
                    <td className="max-w-md text-gray-600">{c.summary ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section title="وقت‌های پیش رو">
          {appts.length === 0 ? (
            <Empty>وقتی ثبت نشده است.</Empty>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {appts.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                  <div>
                    <div className="font-medium">{a.name ?? "بدون نام"} <span className="ltr text-xs text-gray-500">{formatPhone(a.phone)}</span></div>
                    <div className="text-xs text-gray-500">{APPT_KIND[a.kind]}{a.car ? ` — ${a.car}` : ""}</div>
                  </div>
                  <div className="whitespace-nowrap text-gray-700">{jalaliDateTimeShort(a.scheduled_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="منتظر تماس فروشنده">
          {callbacks.length === 0 ? (
            <Empty>درخواست تماس بازی نیست.</Empty>
          ) : (
            <ul className="divide-y divide-gray-100 text-sm">
              {callbacks.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-2">
                  <div>
                    <div className="font-medium">{c.name ?? "بدون نام"} <span className="ltr text-xs text-gray-500">{formatPhone(c.phone)}</span></div>
                    <div className="text-xs text-gray-500">{c.reason}</div>
                  </div>
                  {c.priority === "urgent" && <Badge value="فوری" tone="red" />}
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>
    </div>
  );
}
