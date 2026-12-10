import Link from "next/link";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { StatusSelect } from "@/components/status-select";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q } from "@/lib/db";
import { INTEREST, OPEN_STAGES, STAGE, STAGE_KEYS, sourceLabel } from "@/lib/labels";
import { formatPhone, formatToman, toFaDigits } from "@/lib/persian";

type Row = {
  id: number;
  name: string | null;
  phone: string | null;
  source: string | null;
  stage: string;
  assigned_to: string | null;
  next_followup_at: string | null;
  overdue: boolean;
  last_contact_at: string;
  deal_car: string | null;
  deal_price: number | null;
  interest: string | null;
  want: string | null;
  budget_max: number | null;
  summary: string | null;
};

export default async function PipelinePage({ searchParams }: PageProps<"/admin/pipeline">) {
  await requireAdmin();
  const sp = await searchParams;
  const stage = typeof sp.stage === "string" && STAGE_KEYS.includes(sp.stage) ? sp.stage : "";
  const view = typeof sp.view === "string" ? sp.view : "";

  const counts = await q<{ stage: string; n: number; overdue: number }>(
    `SELECT stage, count(*)::int AS n,
            count(*) FILTER (WHERE next_followup_at < now() AND stage = ANY($1::text[]))::int AS overdue
       FROM customers WHERE phone IS NOT NULL GROUP BY stage`,
    [OPEN_STAGES],
  );
  const byStage = new Map(counts.map((c) => [c.stage, c]));
  const overdueTotal = counts.reduce((s, c) => s + c.overdue, 0);

  const where: string[] = ["c.phone IS NOT NULL"];
  const params: unknown[] = [OPEN_STAGES];
  if (stage) {
    params.push(stage);
    where.push(`c.stage = $${params.length}`);
  } else if (view === "overdue") where.push("c.next_followup_at < now() AND c.stage = ANY($1::text[])");
  else if (view !== "all") where.push("c.stage = ANY($1::text[])");

  const rows = await q<Row>(
    `SELECT c.id, c.name, c.phone, c.source, c.stage, c.assigned_to, c.next_followup_at, c.last_contact_at,
            c.deal_car, c.deal_price,
            (c.next_followup_at < now() AND c.stage = ANY($1::text[])) AS overdue,
            (SELECT interest_level FROM calls WHERE customer_id = c.id AND interest_level IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS interest,
            (SELECT NULLIF(concat_ws(' ', r.brand, r.model, r.body_type, r.usage), '') FROM car_requests r WHERE r.customer_id = c.id ORDER BY r.updated_at DESC LIMIT 1) AS want,
            (SELECT r.budget_max FROM car_requests r WHERE r.customer_id = c.id AND r.budget_max IS NOT NULL ORDER BY r.updated_at DESC LIMIT 1) AS budget_max,
            (SELECT summary FROM calls WHERE customer_id = c.id AND summary IS NOT NULL ORDER BY started_at DESC LIMIT 1) AS summary
       FROM customers c
      WHERE ${where.join(" AND ")}
      ORDER BY (c.next_followup_at < now()) DESC NULLS LAST,
               CASE (SELECT interest_level FROM calls WHERE customer_id = c.id AND interest_level IS NOT NULL ORDER BY started_at DESC LIMIT 1)
                 WHEN 'hot' THEN 0 WHEN 'warm' THEN 1 ELSE 2 END,
               c.next_followup_at NULLS LAST, c.last_contact_at DESC
      LIMIT 300`,
    params,
  );

  const tab = (href: string, label: string, active: boolean, n?: number, warn?: boolean) => (
    <Link
      href={href}
      className={`rounded-xl px-3 py-1.5 text-sm whitespace-nowrap ${active ? "bg-brand-600 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}
    >
      {label}
      {n != null && <span className={`mr-1 text-xs ${active ? "text-white/80" : warn ? "text-red-600" : "text-gray-500"}`}>({toFaDigits(n)})</span>}
    </Link>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="پیگیری فروش"
        description="مشتری‌های علاقه‌مند، مرحله‌ی هر کدام، تاریخ پیگیری بعدی و نتیجه‌ی مذاکره. برای ثبت تماس و نتیجه، روی نام مشتری بزنید."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
        {STAGE_KEYS.map((k) => (
          <Link key={k} href={`/admin/pipeline?stage=${k}`} className={`card !p-3 text-center transition hover:border-brand-500 ${stage === k ? "border-brand-500" : ""}`}>
            <div className="text-xs text-gray-500">{STAGE[k]}</div>
            <div className="mt-1 text-2xl font-bold">{toFaDigits(byStage.get(k)?.n ?? 0)}</div>
          </Link>
        ))}
      </div>

      <Section title={stage ? STAGE[stage] : view === "overdue" ? "پیگیری‌های عقب‌افتاده" : view === "all" ? "همه‌ی مشتری‌ها" : "در حال پیگیری"}>
        <div className="mb-4 flex flex-wrap gap-2">
          {tab("/admin/pipeline", "در حال پیگیری", !stage && !view)}
          {tab("/admin/pipeline?view=overdue", "پیگیری عقب‌افتاده", view === "overdue", overdueTotal, overdueTotal > 0)}
          {tab("/admin/pipeline?view=all", "همه", view === "all")}
        </div>
        {rows.length === 0 ? (
          <Empty>مشتری‌ای در این بخش نیست. مشتری‌هایی که شماره‌شان را به دستیار داده‌اند اینجا می‌آیند.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr>
                  <th>مشتری</th>
                  <th>علاقه</th>
                  <th>خودرو / بودجه</th>
                  <th>مرحله</th>
                  <th>پیگیری بعدی</th>
                  <th>فروشنده</th>
                  <th>آخرین خلاصه</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className={r.overdue ? "bg-red-50/60" : "hover:bg-gray-50"}>
                    <td className="whitespace-nowrap">
                      <Link className="font-medium text-brand-600" href={`/admin/customers/${r.id}`}>{r.name ?? "بدون نام"}</Link>
                      <div className="ltr text-xs text-gray-500">{formatPhone(r.phone)}</div>
                      {r.source && <div className="text-xs text-gray-400">{sourceLabel(r.source)}</div>}
                    </td>
                    <td><Badge value={r.interest} labels={INTEREST} /></td>
                    <td className="text-xs">
                      {r.stage === "won" && r.deal_car ? (
                        <span className="text-emerald-700">✓ {r.deal_car}{r.deal_price ? ` — ${formatToman(r.deal_price)}` : ""}</span>
                      ) : (
                        <>
                          <div>{r.deal_car ?? r.want ?? "—"}</div>
                          {r.budget_max ? <div className="text-gray-500">تا {formatToman(r.budget_max)}</div> : null}
                        </>
                      )}
                    </td>
                    <td><StatusSelect kind="stage" id={r.id} value={r.stage} labels={STAGE} /></td>
                    <td className={`whitespace-nowrap text-xs ${r.overdue ? "font-bold text-red-700" : ""}`}>
                      {r.next_followup_at ? jalaliDateTimeShort(r.next_followup_at) : "—"}
                      {r.overdue && <div>عقب افتاده</div>}
                    </td>
                    <td className="text-xs">{r.assigned_to ?? "—"}</td>
                    <td className="max-w-sm text-xs text-gray-600">{r.summary ?? "—"}</td>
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
