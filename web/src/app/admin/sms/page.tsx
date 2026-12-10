import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { SMS_KIND, SMS_STATUS } from "@/lib/labels";
import { formatPhone } from "@/lib/persian";

export default async function SmsPage() {
  await requireAdmin();
  const rows = await q<{
    id: number;
    created_at: string;
    kind: string;
    recipient: string | null;
    message: string | null;
    status: string;
    call_id: string | null;
  }>(`SELECT id, created_at, kind, recipient, message, status, call_id FROM notifications ORDER BY id DESC LIMIT 300`);
  return (
    <div className="space-y-6">
      <PageHeader
        title="پیامک‌ها"
        description="پیامک‌هایی که n8n بعد از تماس‌ها، برای یادآوری وقت و گزارش روزانه فرستاده است"
      />
      <Section title="۳۰۰ پیامک آخر">
        {rows.length === 0 ? (
          <Empty>هنوز پیامکی ثبت نشده. بعد از راه‌اندازی n8n، پیامک‌های هر تماس اینجا دیده می‌شوند.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>زمان</th>
                  <th>نوع</th>
                  <th>گیرنده</th>
                  <th>متن</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="whitespace-nowrap">
                      {jalaliDateTimeShort(r.created_at)}
                      {r.call_id && (
                        <div>
                          <Link className="text-xs text-brand-600" href={`/admin/calls/${r.call_id}`}>مکالمه</Link>
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap">{SMS_KIND[r.kind] ?? r.kind}</td>
                    <td className="ltr whitespace-nowrap">{formatPhone(r.recipient)}</td>
                    <td className="max-w-md text-xs leading-6 whitespace-pre-line">{r.message ?? "—"}</td>
                    <td><Badge value={r.status} labels={SMS_STATUS} /></td>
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
