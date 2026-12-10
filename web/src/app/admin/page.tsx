import Link from "next/link";
import { Badge, Empty, PageHeader, Section, StatCard, TableWrap } from "@/components/ui";
import { closeStaleCalls } from "@/lib/agent/run";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { APPT_KIND, INTEREST, OUTCOME, channelLabel, sourceLabel } from "@/lib/labels";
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
  followups_due: number;
  won_month: number;
};

type Funnel = { src: string; convs: number; leads: number; booked: number; visited: number; won: number };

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
      (SELECT count(*)::int FROM calls WHERE interest_level = 'hot' AND started_at >= now() - interval '7 days') AS hot_week,
      (SELECT count(*)::int FROM customers WHERE next_followup_at < now() + interval '1 day'
          AND stage IN ('new','contacted','visit_booked','visited','negotiating')) AS followups_due,
      (SELECT count(*)::int FROM customers WHERE stage = 'won' AND stage_updated_at >= now() - interval '30 days') AS won_month
  `))!;

  // قیف فروش ۳۰ روز اخیر به تفکیک منبع: گفت‌وگو ← شماره ← وقت بازدید ← بازدید ← خرید
  const funnel = await q<Funnel>(`
    WITH c AS (
      SELECT cl.id, cl.customer_id,
             CASE WHEN cl.source = 'instagram' OR left(cl.source, 3) = 'ig_' THEN 'instagram'
                  WHEN cl.channel = 'phone' THEN 'phone'
                  ELSE COALESCE(cl.source, 'website') END AS src
        FROM calls cl
       WHERE cl.started_at >= now() - interval '30 days' AND cl.turns > 0 AND COALESCE(cl.source, '') <> 'test'
    )
    SELECT c.src, count(*)::int AS convs,
           count(DISTINCT c.customer_id) FILTER (WHERE cu.phone IS NOT NULL)::int AS leads,
           count(DISTINCT c.customer_id) FILTER (WHERE EXISTS (SELECT 1 FROM appointments a WHERE a.customer_id = c.customer_id))::int AS booked,
           count(DISTINCT c.customer_id) FILTER (WHERE cu.stage IN ('visited', 'negotiating', 'won'))::int AS visited,
           count(DISTINCT c.customer_id) FILTER (WHERE cu.stage = 'won')::int AS won
      FROM c LEFT JOIN customers cu ON cu.id = c.customer_id
     GROUP BY c.src ORDER BY convs DESC`);
  const total = funnel.reduce(
    (t, f) => ({ src: "all", convs: t.convs + f.convs, leads: t.leads + f.leads, booked: t.booked + f.booked, visited: t.visited + f.visited, won: t.won + f.won }),
    { src: "all", convs: 0, leads: 0, booked: 0, visited: 0, won: 0 } as Funnel,
  );
  const pct = (a: number, b: number) => (b ? `${toFaDigits(Math.round((a / b) * 100))}٪` : "—");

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
        <StatCard label="پیگیری امروز و عقب‌افتاده" value={toFaDigits(s.followups_due)} hint={`${toFaDigits(s.won_month)} خرید در ۳۰ روز`} href="/admin/pipeline?view=overdue" />
      </div>

      <Section title="قیف فروش ۳۰ روز اخیر" actions={<Link className="text-sm text-brand-600" href="/admin/pipeline">پیگیری فروش</Link>}>
        {funnel.length === 0 ? (
          <Empty>هنوز گفت‌وگویی در ۳۰ روز اخیر نبوده.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>منبع</th>
                  <th>گفت‌وگو</th>
                  <th>شماره داد</th>
                  <th>وقت بازدید</th>
                  <th>بازدید کرد</th>
                  <th>خرید</th>
                </tr>
              </thead>
              <tbody>
                {[...funnel, ...(funnel.length > 1 ? [total] : [])].map((f) => (
                  <tr key={f.src} className={f.src === "all" ? "font-bold" : ""}>
                    <td>{f.src === "all" ? "همه" : sourceLabel(f.src)}</td>
                    <td>{toFaDigits(f.convs)}</td>
                    <td>{toFaDigits(f.leads)} <span className="text-xs text-gray-400">({pct(f.leads, f.convs)})</span></td>
                    <td>{toFaDigits(f.booked)} <span className="text-xs text-gray-400">({pct(f.booked, f.leads)})</span></td>
                    <td>{toFaDigits(f.visited)}</td>
                    <td className="text-emerald-700">{toFaDigits(f.won)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
        <p className="mt-2 text-xs text-gray-400">درصد «شماره داد» نسبت به گفت‌وگوها و درصد «وقت بازدید» نسبت به مشتری‌هایی است که شماره داده‌اند. «بازدید کرد» و «خرید» از مرحله‌ای می‌آید که فروشنده در پیگیری فروش ثبت می‌کند.</p>
      </Section>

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
