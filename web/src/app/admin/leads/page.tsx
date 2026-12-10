import Link from "next/link";
import { Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { LEAD_STATUS } from "@/lib/labels";
import { formatPhone, formatToman } from "@/lib/persian";

export default async function LeadsPage() {
  await requireAdmin();
  const rows = await q<{
    id: number;
    created_at: string;
    status: string;
    budget_min: number | null;
    budget_max: number | null;
    brand: string | null;
    model: string | null;
    body_type: string | null;
    condition: string | null;
    gearbox: string | null;
    payment_method: string | null;
    usage: string | null;
    notes: string | null;
    matched: string[] | null;
    customer_id: number | null;
    name: string | null;
    phone: string | null;
    call_id: string | null;
  }>(
    `SELECT r.*, cu.name, cu.phone,
            (SELECT array_agg(c.brand || ' ' || c.model || ' (' || c.code || ')') FROM cars c WHERE c.id = ANY(r.matched_car_ids)) AS matched
       FROM car_requests r LEFT JOIN customers cu ON cu.id = r.customer_id
      ORDER BY (r.status = 'matched') DESC, (r.status = 'open') DESC, r.created_at DESC LIMIT 300`,
  );
  return (
    <div className="space-y-6">
      <PageHeader
        title="درخواست‌های خرید"
        description="بودجه و خودروی مورد نظر مشتری‌ها. وقتی خودروی مناسب در اکسل جدید بیاید، وضعیت «خودروی مناسب رسید» می‌شود."
      />
      <Section title="فهرست درخواست‌ها">
        {rows.length === 0 ? (
          <Empty>هنوز درخواستی ثبت نشده.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>مشتری</th>
                  <th>خودروی مورد نظر</th>
                  <th>بودجه</th>
                  <th>پرداخت / کاربرد</th>
                  <th>خودروهای مناسب جدید</th>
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
                      {r.customer_id ? <Link className="text-brand-600" href={`/admin/customers/${r.customer_id}`}>{r.name ?? "بدون نام"}</Link> : <span className="text-gray-400">بدون شماره</span>}
                      <div className="ltr text-xs text-gray-500">{formatPhone(r.phone)}</div>
                    </td>
                    <td>
                      {[r.brand, r.model, r.body_type, r.condition, r.gearbox].filter(Boolean).join("، ") || "هر خودرویی"}
                      {r.notes && <div className="text-xs text-gray-500">{r.notes}</div>}
                    </td>
                    <td className="whitespace-nowrap text-xs">
                      {r.budget_min ? <div>از {formatToman(r.budget_min)}</div> : null}
                      {r.budget_max ? <div>تا {formatToman(r.budget_max)}</div> : null}
                      {!r.budget_min && !r.budget_max && "—"}
                    </td>
                    <td className="text-xs">{[r.payment_method, r.usage].filter(Boolean).join(" / ") || "—"}</td>
                    <td className="text-xs text-emerald-700">{r.matched?.join("، ") ?? "—"}</td>
                    <td><StatusSelect kind="lead" id={r.id} value={r.status} labels={LEAD_STATUS} /></td>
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
