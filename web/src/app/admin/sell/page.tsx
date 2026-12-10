import Link from "next/link";
import { Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { SELL_STATUS } from "@/lib/labels";
import { formatPhone, formatToman, toFaDigits } from "@/lib/persian";

export default async function SellPage() {
  await requireAdmin();
  const rows = await q<{
    id: number;
    created_at: string;
    brand: string | null;
    model: string | null;
    year: number | null;
    mileage_km: number | null;
    color: string | null;
    condition_notes: string | null;
    asking_price: number | null;
    trade_in: boolean;
    status: string;
    customer_id: number | null;
    name: string | null;
    phone: string | null;
    call_id: string | null;
  }>(
    `SELECT s.*, cu.name, cu.phone FROM sell_requests s LEFT JOIN customers cu ON cu.id = s.customer_id
      ORDER BY (s.status = 'new') DESC, s.created_at DESC LIMIT 300`,
  );
  return (
    <div className="space-y-6">
      <PageHeader title="فروش و معاوضه" description="مشتری‌هایی که می‌خواهند خودروی خودشان را بفروشند یا معاوضه کنند" />
      <Section title="درخواست‌ها">
        {rows.length === 0 ? (
          <Empty>درخواستی ثبت نشده.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>مشتری</th>
                  <th>نوع</th>
                  <th>خودرو</th>
                  <th>کارکرد / وضعیت</th>
                  <th>قیمت مدنظر</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">
                      {jalaliDateTimeShort(r.created_at)}
                      {r.call_id && <div><Link className="text-xs text-brand-600" href={`/admin/calls/${r.call_id}`}>مکالمه</Link></div>}
                    </td>
                    <td className="whitespace-nowrap">
                      {r.customer_id ? <Link className="text-brand-600" href={`/admin/customers/${r.customer_id}`}>{r.name ?? "بدون نام"}</Link> : "—"}
                      <div className="ltr text-xs text-gray-500">{formatPhone(r.phone)}</div>
                    </td>
                    <td>{r.trade_in ? "معاوضه" : "فروش"}</td>
                    <td>{[r.brand, r.model, r.year ? toFaDigits(r.year) : null, r.color].filter(Boolean).join(" ")}</td>
                    <td className="text-xs">
                      {r.mileage_km != null ? `${toFaDigits(r.mileage_km.toLocaleString("en-US"))} کیلومتر` : ""}
                      {r.condition_notes && <div className="text-gray-500">{r.condition_notes}</div>}
                    </td>
                    <td className="whitespace-nowrap">{r.asking_price ? formatToman(r.asking_price) : "—"}</td>
                    <td><StatusSelect kind="sell" id={r.id} value={r.status} labels={SELL_STATUS} /></td>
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
