import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { addFollowup, saveCustomerNotes, saveDeal } from "../../actions";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import {
  APPT_KIND,
  APPT_STATUS,
  FOLLOWUP_KIND,
  INTEREST,
  LEAD_STATUS,
  OUTCOME,
  SELL_STATUS,
  STAGE,
  channelLabel,
  sourceLabel,
} from "@/lib/labels";
import { formatPhone, formatToman, toFaDigits } from "@/lib/persian";

const NEXT_OPTIONS: [string, string][] = [
  ["keep", "بدون تغییر"],
  ["0", "امروز"],
  ["1", "فردا"],
  ["2", "پس‌فردا"],
  ["3", "سه روز دیگر"],
  ["7", "هفته‌ی بعد"],
  ["14", "دو هفته‌ی بعد"],
  ["30", "یک ماه بعد"],
  ["none", "پیگیری لازم نیست"],
];

type Customer = {
  id: number;
  name: string | null;
  phone: string | null;
  notes: string | null;
  source: string | null;
  stage: string;
  assigned_to: string | null;
  next_followup_at: string | null;
  deal_car: string | null;
  deal_price: number | null;
  lost_reason: string | null;
  first_contact_at: string;
};

export default async function CustomerDetail({ params }: PageProps<"/admin/customers/[id]">) {
  await requireAdmin();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const c = await q1<Customer>("SELECT * FROM customers WHERE id = $1", [id]);
  if (!c) notFound();
  const [calls, appts, leads, sells, followups, offered] = await Promise.all([
    q<{ id: string; started_at: string; channel: string; source: string | null; outcome: string | null; interest_level: string | null; summary: string | null }>(
      "SELECT id, started_at, channel, source, outcome, interest_level, summary FROM calls WHERE customer_id = $1 ORDER BY started_at DESC",
      [id],
    ),
    q<{ id: number; kind: string; scheduled_at: string; status: string; car: string | null }>(
      `SELECT a.id, a.kind, a.scheduled_at, a.status, cr.brand || ' ' || cr.model AS car
         FROM appointments a LEFT JOIN cars cr ON cr.id = a.car_id WHERE a.customer_id = $1 ORDER BY a.scheduled_at DESC`,
      [id],
    ),
    q<{
      id: number;
      brand: string | null;
      model: string | null;
      body_type: string | null;
      condition: string | null;
      gearbox: string | null;
      budget_min: number | null;
      budget_max: number | null;
      payment_method: string | null;
      usage: string | null;
      notes: string | null;
      status: string;
    }>("SELECT * FROM car_requests WHERE customer_id = $1 ORDER BY created_at DESC", [id]),
    q<{ id: number; brand: string | null; model: string | null; year: number | null; trade_in: boolean; status: string }>(
      "SELECT * FROM sell_requests WHERE customer_id = $1 ORDER BY created_at DESC",
      [id],
    ),
    q<{ id: number; kind: string; note: string | null; result: string | null; created_by: string | null; created_at: string }>(
      "SELECT * FROM followups WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 100",
      [id],
    ),
    // خودروهایی که دستیار به این مشتری پیشنهاد کرد یا برایش مقایسه کرد
    q<{ code: string; title: string; price_toman: number | null; status: string; how: string }>(
      `SELECT DISTINCT ON (cr.code) cr.code, cr.brand || ' ' || cr.model || COALESCE(' ' || cr.trim, '') AS title,
              cr.price_toman, cr.status, m.tool_name AS how
         FROM call_messages m
         JOIN calls cl ON cl.id = m.call_id AND cl.customer_id = $1
         CROSS JOIN LATERAL jsonb_array_elements(
           COALESCE(m.tool_result->'suggestions', m.tool_result->'cars', '[]'::jsonb)) AS x
         JOIN cars cr ON cr.code = x->>'code'
        WHERE m.role = 'tool' AND m.tool_name IN ('suggest_cars', 'compare_cars', 'search_cars')
        ORDER BY cr.code, m.id DESC
        LIMIT 12`,
      [id],
    ),
  ]);
  const lastInterest = calls.find((cl) => cl.interest_level)?.interest_level ?? null;
  const overdue = c.next_followup_at && new Date(c.next_followup_at) < new Date() && !["won", "lost"].includes(c.stage);

  return (
    <div className="space-y-6">
      <PageHeader
        title={c.name ?? "مشتری بدون نام"}
        description={`شماره: ${formatPhone(c.phone)} — اولین تماس: ${jalaliDateTimeShort(c.first_contact_at)}${c.source ? ` — از ${sourceLabel(c.source)}` : ""}`}
        actions={
          <>
            <Badge value={c.stage} labels={STAGE} />
            <Badge value={lastInterest} labels={INTEREST} />
            <Link href="/admin/pipeline" className="btn-ghost">پیگیری فروش</Link>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Section title="پرونده‌ی فروش">
            <form action={saveDeal} className="space-y-3 text-sm">
              <input type="hidden" name="id" value={c.id} />
              <label className="block">
                <span className="text-gray-600">مرحله</span>
                <select name="stage" defaultValue={c.stage} className="input mt-1">
                  {Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-gray-600">فروشنده‌ی مسئول</span>
                <input name="assigned_to" defaultValue={c.assigned_to ?? ""} placeholder="مثلاً آقای رضایی" className="input mt-1" />
              </label>
              <label className="block">
                <span className="text-gray-600">
                  پیگیری بعدی{" "}
                  {c.next_followup_at && (
                    <span className={overdue ? "font-bold text-red-700" : "text-gray-500"}>
                      (فعلاً: {jalaliDateTimeShort(c.next_followup_at)}{overdue ? "، عقب افتاده" : ""})
                    </span>
                  )}
                </span>
                <select name="next" defaultValue="keep" className="input mt-1">
                  {NEXT_OPTIONS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-gray-600">خودروی مورد مذاکره / خریداری‌شده</span>
                <input name="deal_car" defaultValue={c.deal_car ?? ""} placeholder="مثلاً تارا اتوماتیک سفید" className="input mt-1" />
              </label>
              <label className="block">
                <span className="text-gray-600">مبلغ نهایی (تومان)</span>
                <input name="deal_price" defaultValue={c.deal_price ? String(c.deal_price) : ""} inputMode="numeric" placeholder="مثلاً ۱ میلیارد و ۴۵۰ میلیون" className="input mt-1" />
              </label>
              <label className="block">
                <span className="text-gray-600">دلیل انصراف (اگر منصرف شد)</span>
                <input name="lost_reason" defaultValue={c.lost_reason ?? ""} placeholder="مثلاً قیمت، از جای دیگر خرید" className="input mt-1" />
              </label>
              <button className="btn-primary w-full">ذخیره‌ی پرونده</button>
            </form>
          </Section>

          <Section title="یادداشت">
            <form action={saveCustomerNotes} className="space-y-3">
              <input type="hidden" name="id" value={c.id} />
              <input name="name" defaultValue={c.name ?? ""} placeholder="نام" className="input" />
              <textarea name="notes" defaultValue={c.notes ?? ""} rows={4} placeholder="یادداشت فروشنده" className="input" />
              <button className="btn-primary">ذخیره</button>
            </form>
          </Section>
        </div>

        <div className="space-y-6 lg:col-span-2">
          <Section title="نیاز مشتری">
            {leads.length === 0 ? (
              <Empty>هنوز نیازی ثبت نشده.</Empty>
            ) : (
              <ul className="space-y-3 text-sm">
                {leads.map((l) => (
                  <li key={l.id} className="rounded-xl bg-gray-50 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{[l.brand, l.model, l.body_type, l.condition, l.gearbox].filter(Boolean).join("، ") || "هر خودرویی"}</span>
                      <Badge value={l.status} labels={LEAD_STATUS} />
                    </div>
                    <div className="mt-1 text-gray-600">
                      {l.budget_min || l.budget_max
                        ? `بودجه: ${l.budget_min ? `از ${formatToman(l.budget_min)} ` : ""}${l.budget_max ? `تا ${formatToman(l.budget_max)}` : ""}`
                        : "بودجه: —"}
                      {l.payment_method ? ` · پرداخت: ${l.payment_method}` : ""}
                      {l.usage ? ` · کاربرد و اولویت: ${l.usage}` : ""}
                    </div>
                    {l.notes && <div className="mt-1 text-xs text-gray-500">{l.notes}</div>}
                  </li>
                ))}
              </ul>
            )}
            {offered.length > 0 && (
              <div className="mt-4">
                <div className="mb-2 text-sm font-medium text-gray-700">خودروهایی که دستیار پیشنهاد یا مقایسه کرد</div>
                <ul className="flex flex-wrap gap-2 text-xs">
                  {offered.map((o) => (
                    <li key={o.code} className="rounded-lg bg-brand-50 px-2 py-1 text-brand-700">
                      {o.title} ({o.code}){o.price_toman ? ` — ${formatToman(o.price_toman)}` : ""}
                      {o.status === "sold" && " — فروخته شد"}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Section>

          <Section title={`سابقه‌ی پیگیری (${toFaDigits(followups.length)})`}>
            <form action={addFollowup} className="mb-4 grid gap-2 rounded-xl bg-gray-50 p-3 text-sm md:grid-cols-2">
              <input type="hidden" name="id" value={c.id} />
              <select name="kind" defaultValue="call" className="input">
                {Object.entries(FOLLOWUP_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input name="created_by" defaultValue={c.assigned_to ?? ""} placeholder="فروشنده" className="input" />
              <textarea name="note" rows={2} placeholder="چه گفتید؟ مشتری چه گفت؟" className="input md:col-span-2" />
              <input name="result" placeholder="نتیجه، مثلاً «فردا برای بازدید می‌آید» یا «منتظر وام است»" className="input md:col-span-2" />
              <select name="next" defaultValue="keep" className="input">
                {NEXT_OPTIONS.map(([k, v]) => <option key={k} value={k}>پیگیری بعدی: {v}</option>)}
              </select>
              <button className="btn-primary">ثبت پیگیری</button>
            </form>
            {followups.length === 0 ? (
              <Empty>هنوز پیگیری‌ای ثبت نشده.</Empty>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {followups.map((f) => (
                  <li key={f.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      <span>{jalaliDateTimeShort(f.created_at)}</span>
                      <Badge value={FOLLOWUP_KIND[f.kind] ?? f.kind} tone="gray" />
                      {f.created_by && <span>{f.created_by}</span>}
                    </div>
                    {f.note && <p className="mt-1">{f.note}</p>}
                    {f.result && <p className="mt-1 text-emerald-700">نتیجه: {f.result}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title={`گفت‌وگوها با دستیار (${toFaDigits(calls.length)})`}>
            {calls.length === 0 ? <Empty>گفت‌وگویی نیست.</Empty> : (
              <ul className="divide-y divide-gray-100 text-sm">
                {calls.map((cl) => (
                  <li key={cl.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link className="text-brand-600" href={`/admin/calls/${cl.id}`}>{jalaliDateTimeShort(cl.started_at)}</Link>
                      <Badge value={channelLabel(cl.channel, cl.source)} tone="gray" />
                      <Badge value={cl.outcome} labels={OUTCOME} />
                      <Badge value={cl.interest_level} labels={INTEREST} />
                    </div>
                    {cl.summary && <p className="mt-1 text-gray-600">{cl.summary}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <div className="grid gap-6 md:grid-cols-2">
            <Section title="وقت‌ها">
              {appts.length === 0 ? <Empty>—</Empty> : (
                <ul className="space-y-2 text-sm">
                  {appts.map((a) => (
                    <li key={a.id}>
                      {APPT_KIND[a.kind]}{a.car ? ` (${a.car})` : ""} — {jalaliDateTimeShort(a.scheduled_at)} <Badge value={a.status} labels={APPT_STATUS} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="فروش یا معاوضه">
              {sells.length === 0 ? <Empty>—</Empty> : (
                <ul className="space-y-2 text-sm">
                  {sells.map((s) => (
                    <li key={`s${s.id}`}>
                      {s.trade_in ? "معاوضه" : "فروش"}: {s.brand} {s.model} {s.year ? toFaDigits(s.year) : ""} <Badge value={s.status} labels={SELL_STATUS} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        </div>
      </div>
    </div>
  );
}
