import Link from "next/link";
import { Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { APPT_KIND, APPT_STATUS } from "@/lib/labels";
import { formatPhone } from "@/lib/persian";

type Row = {
  id: number;
  scheduled_at: string;
  kind: string;
  status: string;
  notes: string | null;
  customer_id: number | null;
  name: string | null;
  phone: string | null;
  car: string | null;
  call_id: string | null;
};

function ApptTable({ rows }: { rows: Row[] }) {
  if (!rows.length) return <Empty>موردی نیست.</Empty>;
  return (
    <TableWrap>
      <table className="table">
        <thead>
          <tr>
            <th>زمان</th>
            <th>مشتری</th>
            <th>نوع</th>
            <th>خودرو</th>
            <th>توضیح</th>
            <th>وضعیت</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.id}>
              <td className="whitespace-nowrap">{jalaliDateTimeShort(a.scheduled_at)}</td>
              <td className="whitespace-nowrap">
                {a.customer_id ? <Link className="text-brand-600" href={`/admin/customers/${a.customer_id}`}>{a.name ?? "بدون نام"}</Link> : "—"}
                <div className="ltr text-xs text-gray-500">{formatPhone(a.phone)}</div>
              </td>
              <td>{APPT_KIND[a.kind]}</td>
              <td>{a.car ?? "—"}</td>
              <td className="max-w-xs text-gray-600">
                {a.notes ?? ""} {a.call_id && <Link className="text-xs text-brand-600" href={`/admin/calls/${a.call_id}`}>مکالمه</Link>}
              </td>
              <td><StatusSelect kind="appointment" id={a.id} value={a.status} labels={APPT_STATUS} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  );
}

export default async function AppointmentsPage() {
  await requireAdmin();
  const base = `SELECT a.id, a.scheduled_at, a.kind, a.status, a.notes, a.customer_id, a.call_id, cu.name, cu.phone,
                       cr.brand || ' ' || cr.model || COALESCE(' ' || cr.year, '') AS car
                  FROM appointments a LEFT JOIN customers cu ON cu.id = a.customer_id LEFT JOIN cars cr ON cr.id = a.car_id`;
  const [upcoming, past] = await Promise.all([
    q<Row>(`${base} WHERE a.scheduled_at >= now() - interval '2 hours' ORDER BY a.scheduled_at LIMIT 200`),
    q<Row>(`${base} WHERE a.scheduled_at < now() - interval '2 hours' ORDER BY a.scheduled_at DESC LIMIT 100`),
  ]);
  return (
    <div className="space-y-6">
      <PageHeader title="وقت‌های بازدید" description="بازدید حضوری، تست‌درایو و کارشناسی خودروی مشتری" />
      <Section title="پیش رو"><ApptTable rows={upcoming} /></Section>
      <Section title="گذشته"><ApptTable rows={past} /></Section>
    </div>
  );
}
