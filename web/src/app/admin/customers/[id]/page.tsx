import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { saveCustomerNotes } from "../../actions";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { APPT_KIND, APPT_STATUS, INTEREST, LEAD_STATUS, OUTCOME, SELL_STATUS } from "@/lib/labels";
import { formatPhone, formatToman, toFaDigits } from "@/lib/persian";

export default async function CustomerDetail({ params }: PageProps<"/admin/customers/[id]">) {
  await requireAdmin();
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const c = await q1<{ id: number; name: string | null; phone: string | null; notes: string | null; first_contact_at: string }>(
    "SELECT * FROM customers WHERE id = $1",
    [id],
  );
  if (!c) notFound();
  const [calls, appts, leads, sells] = await Promise.all([
    q<{ id: string; started_at: string; outcome: string | null; interest_level: string | null; summary: string | null }>(
      "SELECT id, started_at, outcome, interest_level, summary FROM calls WHERE customer_id = $1 ORDER BY started_at DESC",
      [id],
    ),
    q<{ id: number; kind: string; scheduled_at: string; status: string }>(
      "SELECT id, kind, scheduled_at, status FROM appointments WHERE customer_id = $1 ORDER BY scheduled_at DESC",
      [id],
    ),
    q<{ id: number; brand: string | null; model: string | null; budget_min: number | null; budget_max: number | null; status: string; notes: string | null }>(
      "SELECT * FROM car_requests WHERE customer_id = $1 ORDER BY created_at DESC",
      [id],
    ),
    q<{ id: number; brand: string | null; model: string | null; year: number | null; trade_in: boolean; status: string }>(
      "SELECT * FROM sell_requests WHERE customer_id = $1 ORDER BY created_at DESC",
      [id],
    ),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={c.name ?? "مشتری بدون نام"}
        description={`شماره: ${formatPhone(c.phone)} — اولین تماس: ${jalaliDateTimeShort(c.first_contact_at)}`}
        actions={<Link href="/admin/customers" className="btn-ghost">بازگشت</Link>}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Section title="یادداشت">
          <form action={saveCustomerNotes} className="space-y-3">
            <input type="hidden" name="id" value={c.id} />
            <input name="name" defaultValue={c.name ?? ""} placeholder="نام" className="input" />
            <textarea name="notes" defaultValue={c.notes ?? ""} rows={5} placeholder="یادداشت فروشنده" className="input" />
            <button className="btn-primary">ذخیره</button>
          </form>
        </Section>
        <div className="space-y-6 lg:col-span-2">
          <Section title={`تماس‌ها (${toFaDigits(calls.length)})`}>
            {calls.length === 0 ? <Empty>تماسی نیست.</Empty> : (
              <ul className="divide-y divide-gray-100 text-sm">
                {calls.map((cl) => (
                  <li key={cl.id} className="py-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link className="text-brand-600" href={`/admin/calls/${cl.id}`}>{jalaliDateTimeShort(cl.started_at)}</Link>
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
                    <li key={a.id}>{APPT_KIND[a.kind]} — {jalaliDateTimeShort(a.scheduled_at)} <Badge value={a.status} labels={APPT_STATUS} /></li>
                  ))}
                </ul>
              )}
            </Section>
            <Section title="درخواست‌ها">
              {leads.length + sells.length === 0 ? <Empty>—</Empty> : (
                <ul className="space-y-2 text-sm">
                  {leads.map((l) => (
                    <li key={`l${l.id}`}>
                      خرید: {[l.brand, l.model].filter(Boolean).join(" ") || "هر خودرویی"}
                      {l.budget_max ? ` تا ${formatToman(l.budget_max)}` : ""} <Badge value={l.status} labels={LEAD_STATUS} />
                    </li>
                  ))}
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
