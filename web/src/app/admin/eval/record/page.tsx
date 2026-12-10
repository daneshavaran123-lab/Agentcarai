import Link from "next/link";
import { EvalRecorder } from "@/components/eval-client";
import { PageHeader, Section } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { carNameList } from "@/lib/cars/names";
import { readingScript } from "@/lib/eval/script";

// خودروهایی که برای تمرین تلفظ مهم‌اند (کنار موجودی نمایشگاه)
const FAMOUS: { name: string; brand: string }[] = [
  { name: "سیتروئن C3", brand: "سیتروئن" },
  { name: "ام‌وی‌ام X55", brand: "ام‌وی‌ام" },
  { name: "پژو ۲۰۷", brand: "پژو" },
  { name: "پژو ۲۰۶", brand: "پژو" },
  { name: "فونیکس تیگو ۷", brand: "فونیکس" },
  { name: "جک S5", brand: "جک" },
  { name: "هایما S7", brand: "هایما" },
  { name: "تارا", brand: "" },
  { name: "دنا پلاس", brand: "" },
  { name: "شاهین", brand: "" },
  { name: "کیا سراتو", brand: "کیا" },
  { name: "هیوندای توسان", brand: "هیوندای" },
];

export default async function RecordPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const seed = Number(sp.seed) || 1;
  const [inv, carNames] = await Promise.all([
    q<{ brand: string; model: string }>("SELECT DISTINCT brand, model FROM cars WHERE status = 'available' LIMIT 60").catch(() => []),
    carNameList(),
  ]);
  const cars = [
    ...FAMOUS,
    ...inv.map((c) => ({ name: c.model.includes(c.brand) ? c.model : `${c.brand} ${c.model}`, brand: c.brand })),
  ];
  const script = readingScript(cars, 30, seed);
  return (
    <div className="space-y-6">
      <PageHeader
        title="ضبط نمونه‌ی آزمون"
        description="هر جمله را طبیعی و با لحن خودتان بخوانید. از چند نفر با لهجه‌ها و صداهای مختلف، و در محیط‌های مختلف ضبط کنید."
        actions={
          <>
            <Link href={`/admin/eval/record?seed=${seed + 1}`} className="btn-ghost">جمله‌های تازه</Link>
            <Link href="/admin/eval" className="btn-ghost">بازگشت</Link>
          </>
        }
      />
      <datalist id="car-names">
        {carNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <Section title="ضبط">
        <EvalRecorder script={script} carListId="car-names" />
      </Section>
      <p className="text-xs text-gray-500">
        بهترین نمونه‌ها صدای واقعی تماس‌ها هستند: نگه‌داری صدا را در «سرویس‌های هوش مصنوعی» روشن کنید و در «بازبینی گفتار» متن درست را ثبت کنید.
      </p>
    </div>
  );
}
