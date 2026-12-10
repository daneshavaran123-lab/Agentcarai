import Link from "next/link";
import { Badge, Empty, PageHeader, Section } from "@/components/ui";
import { SalesTestEditor } from "@/components/sales-test-editor";
import { SalesTestRunner } from "@/components/sales-test-runner";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { toFaDigits } from "@/lib/persian";
import {
  ACCEPT_RUNS,
  EXPECTATIONS,
  MIN_SCENARIOS,
  getScenarioText,
  judgeAcceptance,
  markStaleSalesRuns,
  parseScenarios,
  type SalesRun,
} from "@/lib/sales-test";

const RUN_STATUS: Record<string, string> = { running: "در حال اجرا", done: "تمام شد", failed: "ناتمام" };

export default async function SalesTestPage({ searchParams }: PageProps<"/admin/sales-test">) {
  await requireAdmin();
  await markStaleSalesRuns();
  const sp = await searchParams;
  const text = await getScenarioText();
  const scenarios = parseScenarios(text);
  const runs = await q<Omit<SalesRun, "results"> & { passed: number }>(
    `SELECT id, status, llm, total, done, error, created_at, finished_at,
            (SELECT count(*)::int FROM jsonb_array_elements(results) r WHERE (r->>'ok')::boolean) AS passed
       FROM sales_test_runs ORDER BY id DESC LIMIT 10`,
  );
  const runId = Number(sp.run) || runs[0]?.id;
  const run = runId ? await q1<SalesRun>("SELECT * FROM sales_test_runs WHERE id = $1", [runId]) : null;
  const anyRunning = runs.some((r) => r.status === "running");
  // آخرین اجرای چندباره (برای داوری معیار پذیرش)
  const lastBatch = await q1<{ batch: string }>(
    "SELECT batch FROM sales_test_runs WHERE batch IS NOT NULL AND batch_size > 1 ORDER BY id DESC LIMIT 1",
  );
  const batchRuns = lastBatch
    ? await q<SalesRun>("SELECT * FROM sales_test_runs WHERE batch = $1 ORDER BY id", [lastBatch.batch])
    : [];
  const acc = batchRuns.length ? judgeAcceptance(batchRuns) : null;
  const pct = (ok: number, total: number) => `${toFaDigits(total ? Math.floor((ok / total) * 100) : 0)}٪`;
  const passed = run?.results.filter((r) => r.ok).length ?? 0;
  const checks = run?.results.flatMap((r) => r.checks) ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="آزمون فروش"
        description="پیش از انتشار عمومی، سناریوهای واقعی نمایشگاه را با همان سرویس هوش مصنوعی‌ای که به مشتری جواب می‌دهد اجرا کنید. پاسخ‌ها خودکار بررسی می‌شوند و داده‌ی آزمون بعد از هر سناریو پاک می‌شود."
        actions={<SalesTestRunner running={anyRunning} />}
      />

      <Section
        title="معیار پذیرش پیش از انتشار"
        actions={
          acc && (
            <Badge
              value={acc.demo ? "demo" : acc.pass ? "pass" : acc.complete ? "fail" : "running"}
              labels={{ demo: "حالت نمایشی", pass: "قبول", fail: "قبول نشد", running: "ناتمام" }}
              tone={acc.demo ? "amber" : acc.pass ? "green" : acc.complete ? "red" : "blue"}
            />
          )
        }
      >
        {!acc ? (
          <p className="text-sm text-gray-600" data-testid="sales-accept-empty">
            با «اجرای سه‌باره» همه‌ی سناریوها {toFaDigits(ACCEPT_RUNS)} بار با همان سرویس اجرا و داوری می‌شوند: «قیمت‌ها از موجودی» و «فقط خودروی موجود» باید در همه‌ی اجراها ۱۰۰٪ باشند و هر انتظار دیگر دست‌کم ۹۰٪.
          </p>
        ) : (
          <div className="space-y-3" data-testid="sales-accept">
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
              <span>سرویس: {batchRuns[0]?.llm ?? "—"}</span>
              <span>
                اجراها: {toFaDigits(batchRuns.filter((r) => r.status === "done").length)} از {toFaDigits(Math.max(ACCEPT_RUNS, batchRuns.length))}
              </span>
              <span className={acc.scenarios >= MIN_SCENARIOS ? "" : "text-amber-700"}>
                سناریوها: {toFaDigits(acc.scenarios)} (شرط دوم: دست‌کم {toFaDigits(MIN_SCENARIOS)}، یعنی ۱۰ سناریوی آماده و ۳۰ سناریوی واقعی)
              </span>
              {acc.errors > 0 && <span className="text-red-700">سناریوهای ناتمام: {toFaDigits(acc.errors)}</span>}
            </div>
            {acc.demo && (
              <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">این اجراها با حالت نمایشی بود و معیار پذیرش فقط با سرویس هوش مصنوعی واقعی داوری می‌شود.</p>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right text-xs text-gray-500">
                  <th className="py-1 font-normal">بررسی</th>
                  <th className="py-1 font-normal">قبول</th>
                  <th className="py-1 font-normal">درصد</th>
                  <th className="py-1 font-normal">لازم</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {acc.rows.map((r) => (
                  <tr key={r.name} className={r.pass ? "" : "text-red-800"}>
                    <td className="py-1.5">{r.name}</td>
                    <td className="py-1.5">
                      {toFaDigits(r.ok)} از {toFaDigits(r.total)}
                    </td>
                    <td className="py-1.5">{pct(r.ok, r.total)}</td>
                    <td className="py-1.5 text-gray-500">{r.need === 1 ? "۱۰۰٪" : "۹۰٪"}</td>
                    <td className="py-1.5">{r.pass ? "✓" : "✗"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-gray-500">
              اجراهای این داوری:{" "}
              {batchRuns.map((r, i) => (
                <span key={r.id}>
                  {i > 0 && "، "}
                  <Link className="text-brand-600" href={`/admin/sales-test?run=${r.id}`}>
                    آزمون {toFaDigits(r.id)}
                  </Link>
                </span>
              ))}
              . شرط‌های دیگر (داده‌ی واقعی، نمره‌ی فروشنده و اجرای آزمایشی) در راهنمای فروش آمده است.
            </p>
          </div>
        )}
      </Section>

      {run && (
        <Section
          title={`نتیجه‌ی آزمون ${toFaDigits(run.id)}: ${toFaDigits(passed)} از ${toFaDigits(run.total)} سناریو قبول`}
          actions={<Badge value={run.status} labels={RUN_STATUS} tone={run.status === "done" ? (passed === run.total ? "green" : "amber") : run.status === "failed" ? "red" : "blue"} />}
        >
          <div className="mb-4 flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-600">
            <span>سرویس: {run.llm ?? "—"}</span>
            <span>زمان: {jalaliDateTimeShort(run.created_at)}</span>
            <span>بررسی‌های قبول: {toFaDigits(checks.filter((c) => c.ok).length)} از {toFaDigits(checks.length)}</span>
            {run.status === "running" && <span>پیشرفت: {toFaDigits(run.done)} از {toFaDigits(run.total)}</span>}
          </div>
          {run.llm?.includes("حالت نمایشی") && (
            <p className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              این آزمون با «حالت نمایشی» اجرا شد که هوشمند نیست و فقط کلمه‌های کلیدی را می‌شناسد. برای نتیجه‌ی واقعی، سرویس هوش مصنوعی را در صفحه‌ی «سرویس‌های هوش مصنوعی» وصل کنید و دوباره آزمون بگیرید.
            </p>
          )}
          {run.error && <p className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">{run.error}</p>}
          {run.results.length === 0 ? (
            <Empty>در حال اجرای اولین سناریو…</Empty>
          ) : (
            <ul className="space-y-3" data-testid="sales-test-results">
              {run.results.map((r, i) => (
                <li key={i} className={`rounded-xl border p-3 ${r.ok ? "border-emerald-200 bg-emerald-50/40" : "border-red-200 bg-red-50/40"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-medium">{r.ok ? "✅" : "❌"} {r.title}</div>
                    <span className="text-xs text-gray-500">{toFaDigits((r.ms / 1000).toFixed(1))} ثانیه</span>
                  </div>
                  {r.error && <p className="mt-1 text-sm text-red-700">خطا: {r.error}</p>}
                  <ul className="mt-2 space-y-1 text-sm">
                    {r.checks.map((c, j) => (
                      <li key={j} className={c.ok ? "text-emerald-800" : "text-red-800"}>
                        {c.ok ? "✓" : "✗"} {c.name}
                        {c.detail && <span className="text-xs text-gray-500"> — {c.detail}</span>}
                      </li>
                    ))}
                  </ul>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs text-brand-600">متن گفت‌وگو</summary>
                    <ul className="mt-2 space-y-1 text-sm">
                      {r.transcript.map((t, k) =>
                        t.role === "tool" ? (
                          <li key={k} className="text-xs text-gray-400">⚙️ {t.text}</li>
                        ) : (
                          <li key={k} className={t.role === "user" ? "text-gray-900" : "text-brand-700"}>
                            <span className="font-medium">{t.role === "user" ? "مشتری" : "دستیار"}:</span> {t.text}
                          </li>
                        ),
                      )}
                    </ul>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Section title={`سناریوها (${toFaDigits(scenarios.length)})`}>
            <p className="mb-3 text-sm text-gray-600">
              هر سناریو با «## عنوان» شروع می‌شود، بعد پیام‌های مشتری با «مشتری: ...» و در آخر «انتظار: ...». سناریوها را با پرسش‌های واقعی مشتری‌های نمایشگاه جایگزین کنید.
              برای شماره‌ی تلفن از شماره‌ی آزمایشی مثل ۰۹۰۰۰۰۰۰۰۰۱ استفاده کنید، نه شماره‌ی مشتری واقعی.
            </p>
            <SalesTestEditor text={text} />
          </Section>
        </div>
        <div className="space-y-6">
          <Section title="چه چیزهایی بررسی می‌شود">
            <ul className="space-y-2 text-sm">
              <li><b>همیشه:</b> هیچ قیمتی جز قیمت‌های موجودی گفته نشود و هیچ خودروی ناموجودی پیشنهاد نشود.</li>
              {Object.entries(EXPECTATIONS).map(([k, v]) => (
                <li key={k}><b>{k}:</b> {v}</li>
              ))}
            </ul>
          </Section>
          <Section title="آزمون‌های قبلی">
            {runs.length === 0 ? (
              <Empty>هنوز آزمونی اجرا نشده.</Empty>
            ) : (
              <ul className="divide-y divide-gray-100 text-sm">
                {runs.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                    <Link className="text-brand-600" href={`/admin/sales-test?run=${r.id}`}>
                      {jalaliDateTimeShort(r.created_at)}
                    </Link>
                    <span className="text-xs text-gray-500">{toFaDigits(r.passed)} از {toFaDigits(r.total)}</span>
                    <Badge value={r.status} labels={RUN_STATUS} />
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
