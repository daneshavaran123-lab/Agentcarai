import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { STAGE, sourceLabel } from "@/lib/labels";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { formatPhone, normalizeFa, toFaDigits } from "@/lib/persian";

export default async function CustomersPage({ searchParams }: PageProps<"/admin/customers">) {
  await requireAdmin();
  const sp = await searchParams;
  const search = typeof sp.q === "string" ? sp.q : "";
  const params: unknown[] = [];
  let where = "";
  if (search) {
    const s = normalizeFa(search);
    params.push(`%${s}%`, `%${s.replace(/\D/g, "") || "x"}%`);
    where = "WHERE normalize_fa(c.name) LIKE $1 OR c.phone LIKE $2";
  }
  const rows = await q<{
    id: number;
    name: string | null;
    phone: string | null;
    calls: number;
    appts: number;
    open_leads: number;
    last_contact_at: string;
    last_summary: string | null;
    stage: string;
    source: string | null;
  }>(
    `SELECT c.id, c.name, c.phone, c.last_contact_at, c.stage, c.source,
            (SELECT count(*)::int FROM calls WHERE customer_id = c.id) AS calls,
            (SELECT count(*)::int FROM appointments WHERE customer_id = c.id) AS appts,
            (SELECT count(*)::int FROM car_requests WHERE customer_id = c.id AND status IN ('open','matched')) AS open_leads,
            (SELECT summary FROM calls WHERE customer_id = c.id AND summary IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS last_summary
       FROM customers c ${where}
      ORDER BY c.last_contact_at DESC LIMIT 200`,
    params,
  );
  return (
    <div className="space-y-6">
      <PageHeader title="مشتری‌ها" description="همه‌ی کسانی که تماس گرفته‌اند و اطلاعاتشان ثبت شده" />
      <Section title={`${toFaDigits(rows.length)} مشتری`}>
        <form className="mb-4 flex gap-2">
          <input name="q" defaultValue={search} placeholder="جستجوی نام یا شماره" className="input max-w-sm" />
          <button className="btn-primary">جستجو</button>
        </form>
        {rows.length === 0 ? (
          <Empty>مشتری‌ای پیدا نشد.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>نام</th>
                  <th>شماره</th>
                  <th>مرحله</th>
                  <th>منبع</th>
                  <th>تماس‌ها</th>
                  <th>وقت‌ها</th>
                  <th>درخواست باز</th>
                  <th>آخرین تماس</th>
                  <th>آخرین خلاصه</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className="hover:bg-gray-50">
                    <td><Link className="text-brand-600" href={`/admin/customers/${c.id}`}>{c.name ?? "بدون نام"}</Link></td>
                    <td className="ltr whitespace-nowrap">{formatPhone(c.phone)}</td>
                    <td><Badge value={c.stage} labels={STAGE} /></td>
                    <td className="text-xs">{sourceLabel(c.source) ?? "—"}</td>
                    <td>{toFaDigits(c.calls)}</td>
                    <td>{toFaDigits(c.appts)}</td>
                    <td>{toFaDigits(c.open_leads)}</td>
                    <td className="whitespace-nowrap">{jalaliDateTimeShort(c.last_contact_at)}</td>
                    <td className="max-w-md text-gray-600">{c.last_summary ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>
    </div>
  );
}
