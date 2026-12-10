import Link from "next/link";
import { notFound } from "next/navigation";
import { RunControls } from "@/components/eval-client";
import { Badge, Empty, PageHeader, Section, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q1 } from "@/lib/db";
import { HYBRID, RUN_STATUS, engineChoices, engineStats, markStaleRuns, runResults, tagsOf, wilsonUpper, type EngineStats, type ResultRow } from "@/lib/eval/bench";
import type { CarOutcome } from "@/lib/eval/metrics";
import { toFaDigits } from "@/lib/persian";

const OUT: Record<CarOutcome, { label: string; tone: string }> = {
  correct: { label: "درست", tone: "green" },
  asked: { label: "می‌پرسد", tone: "blue" },
  asked_wrong: { label: "می‌پرسد (گزینه‌ی درست نیست)", tone: "amber" },
  wrong: { label: "اشتباه بدون پرسش", tone: "red" },
  missed: { label: "نشنید", tone: "gray" },
};

const pct = (x: number | null | undefined) => (x == null ? "—" : `${toFaDigits((x * 100).toFixed(1))}٪`);
const sec = (ms: number | null | undefined) => (ms == null ? "—" : `${toFaDigits((ms / 1000).toFixed(2))} ث`);

/** بهترین موتور: کمترین «اشتباه بدون پرسش»، بعد بیشترین «درست یا پرسیده»، بعد سریع‌تر */
function best(stats: EngineStats[]): EngineStats | null {
  const ok = stats.filter((s) => s.withCar >= 1);
  if (ok.length < 2) return null;
  return [...ok].sort(
    (a, b) =>
      (a.wrongRate ?? 1) - (b.wrongRate ?? 1) ||
      (b.carResolved ?? 0) - (a.carResolved ?? 0) ||
      (b.carAccuracy ?? 0) - (a.carAccuracy ?? 0) ||
      (a.p50 ?? Infinity) - (b.p50 ?? Infinity),
  )[0];
}

export default async function RunReport({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^\d+$/.test(id)) notFound();
  await markStaleRuns().catch(() => {});
  const run = await q1<{
    id: number;
    name: string | null;
    engines: string[];
    options: { phone?: boolean; snr?: number | null; tag?: string | null };
    status: string;
    total: number;
    done: number;
    error: string | null;
    created_at: string;
  }>("SELECT * FROM eval_runs WHERE id = $1", [id]);
  if (!run) notFound();
  const [rows, choices] = await Promise.all([runResults(run.id), engineChoices()]);
  const names = new Map(choices.map((c) => [c.id, c.name]));
  const nameOf = (e: string) => names.get(e) ?? (e === HYBRID ? "ترکیبی" : e);
  const by = (e: string) => rows.filter((r) => r.engine === e);
  const stats = run.engines.map((e) => engineStats(e, by(e)));
  const top = run.status === "done" ? best(stats) : null;

  const tags = [...new Set(rows.flatMap((r) => tagsOf(r.tags)))].sort();
  const samples = new Map<number, ResultRow[]>();
  for (const r of rows) samples.set(r.sample_id, [...(samples.get(r.sample_id) ?? []), r]);
  const sampleList = [...samples.entries()].slice(0, 300);

  return (
    <div className="space-y-6">
      <PageHeader
        title={run.name || `آزمون ${toFaDigits(run.id)}`}
        description={`${jalaliDateTimeShort(run.created_at)} — ${
          [run.options.phone && "شبیه‌سازی خط تلفن", run.options.snr != null && `نویز ${toFaDigits(run.options.snr)} دسی‌بل`, run.options.tag && `فقط برچسب «${run.options.tag}»`]
            .filter(Boolean)
            .join("، ") || "صدای اصلی نمونه‌ها"
        }`}
        actions={<Link href="/admin/eval" className="btn-ghost">بازگشت</Link>}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Badge value={run.status} labels={RUN_STATUS} tone={run.status === "done" ? "green" : run.status === "running" ? "blue" : "gray"} />
        <span className="text-sm" data-testid="run-progress">{toFaDigits(run.done)} از {toFaDigits(run.total)}</span>
        <div className="h-2 w-48 overflow-hidden rounded bg-gray-100">
          <div className="h-full bg-brand-600" style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} />
        </div>
        <RunControls id={run.id} status={run.status} />
      </div>
      {run.error && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{run.error}</p>}

      <Section title="مقایسه‌ی موتورها">
        {!rows.length ? (
          <Empty>هنوز نتیجه‌ای نیست…</Empty>
        ) : (
          <>
            <TableWrap>
              <table className="table text-sm" data-testid="engine-table">
                <thead>
                  <tr>
                    <th>موتور</th>
                    <th title="نام خودروی درست، بدون نیاز به پرسیدن">نام خودرو درست</th>
                    <th title="درست یا مبهم با گزینه‌ی درست (سیستم از مشتری می‌پرسد)">درست یا پرسیده</th>
                    <th title="نام اشتباه بدون ابهام: سیستم بدون پرسیدن اشتباه می‌فهمید (پیش از بازخوانی و تأیید)">اشتباه بدون پرسش</th>
                    <th>نشنید</th>
                    <th>خطای حرف (CER)</th>
                    <th>خطای کلمه (WER)</th>
                    <th>زمان (میانه / ۹۰٪)</th>
                    <th>خطا یا خالی</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.map((s) => (
                    <tr key={s.engine} className={top?.engine === s.engine ? "bg-emerald-50" : ""}>
                      <td className="font-medium">
                        {nameOf(s.engine)}
                        {s.engine === HYBRID && s.n > 0 && <div className="text-xs text-gray-500">موتور دوم در {pct(s.rechecked / s.n)} موارد</div>}
                      </td>
                      <td>{pct(s.carAccuracy)}</td>
                      <td>{pct(s.carResolved)}</td>
                      <td className={s.outcomes.wrong ? "font-bold text-red-700" : ""}>
                        {toFaDigits(s.outcomes.wrong)} از {toFaDigits(s.withCar)}
                        <div className="text-[10px] text-gray-500">حد بالای ۹۵٪: {pct(wilsonUpper(s.outcomes.wrong, s.withCar))}</div>
                      </td>
                      <td>{toFaDigits(s.outcomes.missed)}</td>
                      <td>{pct(s.cer)}</td>
                      <td>{pct(s.wer)}</td>
                      <td className="whitespace-nowrap">{sec(s.p50)} / {sec(s.p90)}</td>
                      <td>{toFaDigits(s.errors)} / {toFaDigits(s.empty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            {top && (
              <p className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800" data-testid="best-engine">
                در این آزمون «{nameOf(top.engine)}» کمترین نام اشتباهِ بدون پرسش را داشت ({pct(top.wrongRate)}) و {pct(top.carResolved)} نام‌ها را درست فهمید یا درست پرسید.
                {top.withCar < 200 && ` با ${toFaDigits(top.withCar)} نمونه‌ی دارای نام خودرو، نتیجه هنوز قطعی نیست؛ حداقل ۲۰۰ نمونه پیشنهاد می‌شود.`}
              </p>
            )}
            <p className="mt-2 text-xs text-gray-500">
              «اشتباه بدون پرسش» یعنی موتور نام خودروی دیگری را واضح شنید. در مکالمه‌ی واقعی این هم پیش از ثبت برای مشتری خوانده می‌شود و با «نه» اصلاح می‌شود؛
              ولی هرچه کمتر باشد، مکالمه کوتاه‌تر و مطمئن‌تر است. خطای کلمه پس از یکسان‌سازی نام خودروها و ارقام حساب شده است.
            </p>
          </>
        )}
      </Section>

      {tags.length > 0 && rows.length > 0 && (
        <Section title="به تفکیک برچسب (لهجه، محیط، تلفن …)">
          <TableWrap>
            <table className="table text-sm">
              <thead>
                <tr>
                  <th>برچسب</th>
                  {run.engines.map((e) => (
                    <th key={e}>{nameOf(e)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tags.map((t) => (
                  <tr key={t}>
                    <td>{t}</td>
                    {run.engines.map((e) => {
                      const s = engineStats(e, by(e).filter((r) => tagsOf(r.tags).includes(t)));
                      return (
                        <td key={e} className="text-xs">
                          درست {pct(s.carAccuracy)} · اشتباه {toFaDigits(s.outcomes.wrong)} · WER {pct(s.wer)} ({toFaDigits(s.n)})
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        </Section>
      )}

      {sampleList.length > 0 && (
        <Section title="نمونه به نمونه">
          <TableWrap>
            <table className="table text-sm">
              <thead>
                <tr>
                  <th>نمونه</th>
                  {run.engines.map((e) => (
                    <th key={e}>{nameOf(e)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sampleList.map(([sid, rs]) => (
                  <tr key={sid}>
                    <td className="min-w-56 align-top">
                      <audio
                        controls
                        preload="none"
                        className="h-8 w-48"
                        src={`/api/admin/eval/samples/${sid}/audio${run.options.phone || run.options.snr != null ? `?phone=${run.options.phone ? 1 : 0}${run.options.snr != null ? `&snr=${run.options.snr}` : ""}` : ""}`}
                      />
                      <div className="mt-1">{rs[0].reference}</div>
                      {rs[0].expected_car && <div className="text-xs text-gray-500">خودرو: {rs[0].expected_car}</div>}
                    </td>
                    {run.engines.map((e) => {
                      const r = rs.find((x) => x.engine === e);
                      if (!r) return <td key={e}>…</td>;
                      return (
                        <td key={e} className="align-top text-xs">
                          {r.error ? <span className="text-red-600">خطا: {r.error}</span> : <div>«{r.text || "(خالی)"}»</div>}
                          {r.outcome && (
                            <div className="mt-1">
                              <Badge value={r.outcome} labels={Object.fromEntries(Object.entries(OUT).map(([k, v]) => [k, v.label]))} tone={OUT[r.outcome].tone} />
                              {r.outcome !== "correct" && (r.cars?.length || r.maybe?.length) ? (
                                <span className="mr-1 text-gray-500">{[...(r.cars ?? []), ...(r.maybe ?? [])].join(" / ")}</span>
                              ) : null}
                            </div>
                          )}
                          <div className="ltr text-[10px] text-gray-400">
                            {r.ms ?? "—"}ms{r.confidence != null ? ` · ${r.confidence.toFixed(2)}` : ""}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          {samples.size > sampleList.length && <p className="mt-2 text-xs text-gray-500">۳۰۰ نمونه‌ی اول نشان داده شد؛ همه در فایل CSV است.</p>}
        </Section>
      )}
    </div>
  );
}
