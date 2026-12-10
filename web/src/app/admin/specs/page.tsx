import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { toFaDigits } from "@/lib/persian";
import { MAINTENANCE_FA, PARTS_FA, RESALE_FA, fuelText, missingSpecFields, specsForCars, type CarSpec } from "@/lib/specs";

export default async function SpecsPage() {
  await requireAdmin();
  // یک خودروی نمونه از هر مدل موجود، برای اینکه ببینیم مشخصاتش ثبت شده یا نه
  const models = await q<{ id: number; brand: string; model: string; trim: string | null; n: number }>(
    `SELECT DISTINCT ON (normalize_fa(brand || ' ' || model)) id, brand, model, trim,
            count(*) OVER (PARTITION BY normalize_fa(brand || ' ' || model))::int AS n
       FROM cars WHERE status IN ('available', 'reserved')
      ORDER BY normalize_fa(brand || ' ' || model), id`,
  );
  const specByCar = await specsForCars(models);
  const specs = await q<CarSpec>("SELECT * FROM car_specs ORDER BY brand, model, trim NULLS FIRST");
  const covered = models.filter((m) => specByCar.has(m.id)).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="مشخصات و مقایسه"
        description="مصرف سوخت، هزینه‌ی نگهداری، قطعات، نقدشوندگی و امکانات هر مدل. دستیار برای پیشنهاد و مقایسه فقط از همین اطلاعات استفاده می‌کند."
        actions={
          <>
            <a className="btn-ghost" href="/api/admin/inventory/export">دریافت اکسل فعلی</a>
            <Link className="btn-primary" href="/admin/inventory">بارگذاری اکسل</Link>
          </>
        }
      />

      <Section title={`پوشش موجودی: ${toFaDigits(covered)} از ${toFaDigits(models.length)} مدل موجود مشخصات دارند`}>
        <p className="mb-4 text-sm text-gray-600">
          مشخصات را در برگه‌ی «مشخصات مدل‌ها» همان فایل اکسل موجودی بنویسید (برای هر مدل یک ردیف) و فایل را در صفحه‌ی موجودی بارگذاری کنید.
          برای مدلی که مشخصات ندارد یا ستونی خالی است، دستیار حدس نمی‌زند و می‌گوید کارشناس فروش اطلاعات دقیق را می‌دهد.
        </p>
        {models.length === 0 ? (
          <Empty>هنوز خودرویی در موجودی نیست.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>مدل موجود</th>
                  <th>تعداد</th>
                  <th>وضعیت مشخصات</th>
                  <th>ثبت نشده</th>
                </tr>
              </thead>
              <tbody>
                {models.map((m) => {
                  const s = specByCar.get(m.id);
                  const missing = missingSpecFields(s);
                  return (
                    <tr key={m.id}>
                      <td>{m.brand} {m.model}</td>
                      <td>{toFaDigits(m.n)}</td>
                      <td>
                        {!s ? <Badge value="ندارد" tone="red" /> : missing.length ? <Badge value="ناقص" tone="amber" /> : <Badge value="کامل" tone="green" />}
                      </td>
                      <td className="text-xs text-gray-500">{missing.join("، ") || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title={`مشخصات ثبت‌شده (${toFaDigits(specs.length)} مدل)`}>
        {specs.length === 0 ? (
          <Empty>هنوز مشخصاتی ثبت نشده. قالب اکسل را از صفحه‌ی موجودی بگیرید؛ برگه‌ی «مشخصات مدل‌ها» را پر کنید.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>مدل</th>
                  <th>موتور</th>
                  <th>مصرف سوخت</th>
                  <th>نگهداری</th>
                  <th>قطعات</th>
                  <th>نقدشوندگی</th>
                  <th>امکانات و ایمنی</th>
                  <th>قوت / ضعف</th>
                  <th>مناسب برای</th>
                </tr>
              </thead>
              <tbody>
                {specs.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="whitespace-nowrap">
                      {s.brand} {s.model}{s.trim ? ` (${s.trim})` : ""}
                      {s.source_note && <div className="text-xs text-gray-400">منبع: {s.source_note}</div>}
                    </td>
                    <td className="text-xs">{s.engine ?? "—"}</td>
                    <td className="text-xs">{fuelText(s) ?? "—"}</td>
                    <td className="text-xs">{s.maintenance ? MAINTENANCE_FA[s.maintenance] : "—"}{s.maintenance_note && <div className="text-gray-500">{s.maintenance_note}</div>}</td>
                    <td className="text-xs">{s.parts ? PARTS_FA[s.parts] : "—"}</td>
                    <td className="text-xs">{s.resale ? RESALE_FA[s.resale] : "—"}</td>
                    <td className="max-w-xs text-xs">{s.features ?? "—"}{s.safety && <div className="text-gray-500">ایمنی: {s.safety}</div>}</td>
                    <td className="max-w-xs text-xs">
                      {s.pros && <div className="text-emerald-700">+ {s.pros}</div>}
                      {s.cons && <div className="text-red-700">− {s.cons}</div>}
                    </td>
                    <td className="text-xs">{s.suitable_for ?? "—"}</td>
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
