import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { CALLBACK_STATUS } from "@/lib/labels";
import { formatPhone } from "@/lib/persian";

export default async function CallbacksPage() {
  await requireAdmin();
  const rows = await q<{
    id: number;
    created_at: string;
    reason: string | null;
    priority: string;
    preferred_time: string | null;
    status: string;
    customer_id: number | null;
    name: string | null;
    phone: string | null;
    call_id: string | null;
  }>(
    `SELECT cb.*, cu.name, cu.phone FROM callback_requests cb LEFT JOIN customers cu ON cu.id = cb.customer_id
      ORDER BY (cb.status = 'open') DESC, (cb.priority = 'urgent') DESC, cb.created_at DESC LIMIT 300`,
  );
  return (
    <div className="space-y-6">
      <PageHeader title="درخواست تماس" description="مشتری‌هایی که خواسته‌اند فروشنده یا مدیر با آن‌ها تماس بگیرد" />
      <Section title="فهرست">
        {rows.length === 0 ? (
          <Empty>درخواستی ثبت نشده.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>مشتری</th>
                  <th>موضوع</th>
                  <th>زمان مناسب</th>
                  <th>اولویت</th>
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
                    <td className="max-w-md">{r.reason ?? "—"}</td>
                    <td>{r.preferred_time ?? "—"}</td>
                    <td>{r.priority === "urgent" ? <Badge value="فوری" tone="red" /> : "عادی"}</td>
                    <td><StatusSelect kind="callback" id={r.id} value={r.status} labels={CALLBACK_STATUS} /></td>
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
