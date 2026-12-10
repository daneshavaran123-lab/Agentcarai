import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { InventoryUpload } from "@/components/inventory-upload";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { CAR_STATUS } from "@/lib/labels";
import { formatToman, normalizeFa, toFaDigits } from "@/lib/persian";

export default async function InventoryPage({ searchParams }: PageProps<"/admin/inventory">) {
  await requireAdmin();
  const sp = await searchParams;
  const search = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" && sp.status in CAR_STATUS ? sp.status : "";
  const where: string[] = [];
  const params: unknown[] = [];
  if (search) {
    params.push(`%${normalizeFa(search)}%`);
    where.push(`(search_text LIKE $${params.length} OR lower(code) LIKE $${params.length})`);
  }
  if (status) {
    params.push(status);
    where.push(`status = $${params.length}`);
  }
  const [cars, imports, counts] = await Promise.all([
    q<{
      id: number;
      code: string;
      brand: string;
      model: string;
      trim: string | null;
      year: number | null;
      color: string | null;
      mileage_km: number | null;
      gearbox: string | null;
      condition: string | null;
      price_toman: number | null;
      negotiable: boolean;
      installment: boolean;
      status: string;
      updated_at: string;
    }>(
      `SELECT * FROM cars ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
        ORDER BY status = 'available' DESC, brand, model, price_toman LIMIT 500`,
      params,
    ),
    q<{ id: number; filename: string | null; rows_total: number; rows_inserted: number; rows_updated: number; rows_failed: number; rows_deactivated: number; created_at: string }>(
      "SELECT * FROM inventory_imports ORDER BY created_at DESC LIMIT 5",
    ),
    q<{ status: string; n: number }>("SELECT status, count(*)::int AS n FROM cars GROUP BY status"),
  ]);
  const count = (s: string) => counts.find((c) => c.status === s)?.n ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="موجودی خودرو"
        description="منبع اصلی موجودی فایل اکسل است. هر بار قیمت یا موجودی عوض شد، فایل را دوباره بارگذاری کنید."
        actions={
          <>
            <a className="btn-ghost" href="/api/admin/inventory/template">دانلود قالب اکسل</a>
            <a className="btn-ghost" href="/api/admin/inventory/export">دانلود موجودی فعلی</a>
          </>
        }
      />

      <Section title="بارگذاری فایل اکسل">
        <InventoryUpload />
        {imports.length > 0 && (
          <div className="mt-4 text-xs text-gray-500">
            آخرین بارگذاری‌ها:
            <ul className="mt-1 space-y-1">
              {imports.map((i) => (
                <li key={i.id}>
                  {jalaliDateTimeShort(i.created_at)} — {i.filename}: {toFaDigits(i.rows_inserted)} جدید، {toFaDigits(i.rows_updated)} به‌روز
                  {i.rows_deactivated ? `، ${toFaDigits(i.rows_deactivated)} مخفی` : ""}
                  {i.rows_failed ? `، ${toFaDigits(i.rows_failed)} خطا` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>

      <Section title={`خودروها — ${toFaDigits(count("available"))} موجود، ${toFaDigits(count("reserved"))} رزرو، ${toFaDigits(count("sold"))} فروخته‌شده`}>
        <form className="mb-4 flex flex-wrap gap-2">
          <input name="q" defaultValue={search} placeholder="جستجوی برند، مدل یا کد" className="input max-w-xs" />
          <select name="status" defaultValue={status} className="input max-w-[10rem]">
            <option value="">همه</option>
            {Object.entries(CAR_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <button className="btn-primary">فیلتر</button>
        </form>
        {cars.length === 0 ? (
          <Empty>خودرویی نیست. قالب اکسل را دانلود و پر کنید، سپس بارگذاری کنید.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>کد</th>
                  <th>خودرو</th>
                  <th>سال</th>
                  <th>رنگ</th>
                  <th>کارکرد</th>
                  <th>گیربکس</th>
                  <th>قیمت</th>
                  <th>شرایط</th>
                  <th>وضعیت</th>
                </tr>
              </thead>
              <tbody>
                {cars.map((c) => (
                  <tr key={c.id}>
                    <td className="ltr text-xs whitespace-nowrap text-gray-500">{c.code}</td>
                    <td className="whitespace-nowrap font-medium">{[c.brand, c.model, c.trim].filter(Boolean).join(" ")}</td>
                    <td>{c.year ? toFaDigits(c.year) : "—"}</td>
                    <td>{c.color ?? "—"}</td>
                    <td className="whitespace-nowrap">{c.condition === "صفر" ? "صفر" : c.mileage_km != null ? toFaDigits(c.mileage_km.toLocaleString("en-US")) : "—"}</td>
                    <td>{c.gearbox ?? "—"}</td>
                    <td className="whitespace-nowrap">{formatToman(c.price_toman)}</td>
                    <td className="space-x-1 space-x-reverse whitespace-nowrap">
                      {c.negotiable && <Badge value="توافقی" tone="blue" />}
                      {c.installment && <Badge value="اقساطی" tone="purple" />}
                    </td>
                    <td><StatusSelect kind="car" id={c.id} value={c.status} labels={CAR_STATUS} /></td>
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
