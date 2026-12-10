import Link from "next/link";
import { DeleteSample, EvalStart, EvalUpload } from "@/components/eval-client";
import { Badge, Empty, PageHeader, Section, StatCard, TableWrap } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { RUN_STATUS, engineChoices, markStaleRuns, tagsOf } from "@/lib/eval/bench";
import { hasFfmpeg } from "@/lib/eval/audio";
import { toFaDigits } from "@/lib/persian";

const TARGET = 200;
const SOURCE: Record<string, string> = { upload: "بارگذاری", recording: "ضبط در پنل", call: "تماس واقعی" };

export default async function EvalPage() {
  await requireAdmin();
  await markStaleRuns().catch(() => {});
  const [stats, tagRows, samples, runs, engines, ffmpeg] = await Promise.all([
    q1<{ n: number; with_car: number; with_ref: number; upload: number; recording: number; call: number; minutes: number }>(
      `SELECT count(*)::int AS n, count(expected_car)::int AS with_car, count(*) FILTER (WHERE reference <> '')::int AS with_ref,
              count(*) FILTER (WHERE source = 'upload')::int AS upload, count(*) FILTER (WHERE source = 'recording')::int AS recording,
              count(*) FILTER (WHERE source = 'call')::int AS call, coalesce(sum(duration_ms), 0)::float / 60000 AS minutes
         FROM eval_samples`,
    ),
    q<{ tags: string | null }>("SELECT tags FROM eval_samples WHERE tags IS NOT NULL"),
    q<{ id: number; reference: string; expected_car: string | null; tags: string | null; source: string; duration_ms: number | null; created_at: string }>(
      "SELECT id, reference, expected_car, tags, source, duration_ms, created_at FROM eval_samples ORDER BY id DESC LIMIT 50",
    ),
    q<{ id: number; name: string | null; engines: string[]; options: { phone?: boolean; snr?: number | null; tag?: string | null }; status: string; total: number; done: number; created_at: string }>(
      "SELECT id, name, engines, options, status, total, done, created_at FROM eval_runs ORDER BY id DESC LIMIT 30",
    ),
    engineChoices(),
    hasFfmpeg(),
  ]);
  const tagCount = new Map<string, number>();
  for (const r of tagRows) for (const t of tagsOf(r.tags)) tagCount.set(t, (tagCount.get(t) ?? 0) + 1);
  const n = stats?.n ?? 0;
  const engineName = new Map(engines.map((e) => [e.id, e.name]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="آزمون گفتار"
        description="سرویس‌های تبدیل گفتار به متن را با صدای واقعی مشتری‌ها مقایسه کنید: درستی نام خودرو، نام اشتباهِ بدون پرسش، خطای کلمه و سرعت."
        actions={
          <>
            <Link href="/admin/eval/record" className="btn-primary">ضبط نمونه</Link>
            <Link href="/admin/review" className="btn-ghost">بازبینی تماس‌ها</Link>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="نمونه‌ها" value={`${toFaDigits(n)} از ${toFaDigits(TARGET)}`} hint={n >= TARGET ? "به حداقل پیشنهادی رسید" : `${toFaDigits(TARGET - n)} نمونه‌ی دیگر لازم است`} />
        <StatCard label="با نام خودروی درست" value={toFaDigits(stats?.with_car ?? 0)} hint={`${toFaDigits(stats?.with_ref ?? 0)} با متن درست`} />
        <StatCard label="منبع" value={`${toFaDigits(stats?.call ?? 0)} تماس واقعی`} hint={`${toFaDigits(stats?.recording ?? 0)} ضبط، ${toFaDigits(stats?.upload ?? 0)} بارگذاری`} />
        <StatCard label="مدت کل" value={`${toFaDigits(Math.round(stats?.minutes ?? 0))} دقیقه`} />
      </div>
      <div className="h-2 overflow-hidden rounded bg-gray-100">
        <div className="h-full bg-brand-600" style={{ width: `${Math.min(100, (n / TARGET) * 100)}%` }} />
      </div>
      {tagCount.size > 0 && (
        <div className="flex flex-wrap gap-2 text-xs">
          {[...tagCount].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([t, c]) => (
            <span key={t} className="rounded-full bg-gray-100 px-2 py-1">{t}: {toFaDigits(c)}</span>
          ))}
        </div>
      )}

      <Section title="شروع آزمون">
        <EvalStart engines={engines} />
      </Section>

      <Section title="آزمون‌ها">
        {!runs.length ? (
          <Empty>هنوز آزمونی اجرا نشده است.</Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr><th>آزمون</th><th>موتورها</th><th>شرایط</th><th>وضعیت</th><th>زمان</th></tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id}>
                    <td><Link className="text-brand-600" href={`/admin/eval/runs/${r.id}`}>{r.name || `آزمون ${toFaDigits(r.id)}`}</Link></td>
                    <td className="text-xs">{r.engines.map((e) => engineName.get(e) ?? e).join("، ")}</td>
                    <td className="text-xs">
                      {[r.options.phone && "تلفن", r.options.snr != null && `نویز ${toFaDigits(r.options.snr)}dB`, r.options.tag && `برچسب «${r.options.tag}»`].filter(Boolean).join("، ") || "صدای اصلی"}
                    </td>
                    <td><Badge value={r.status} labels={RUN_STATUS} tone={r.status === "done" ? "green" : r.status === "running" ? "blue" : "gray"} /> {r.status === "running" && `${toFaDigits(r.done)}/${toFaDigits(r.total)}`}</td>
                    <td className="text-xs">{jalaliDateTimeShort(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
        )}
      </Section>

      <Section title="افزودن نمونه از فایل">
        <EvalUpload />
        {!ffmpeg && (
          <p className="mt-3 text-xs text-amber-700">
            ffmpeg روی سرور نصب نیست: فایل‌های غیر WAV همان‌طور ذخیره و به موتورها فرستاده می‌شوند، ولی شبیه‌سازی تلفن فقط روی WAV انجام می‌شود.
          </p>
        )}
      </Section>

      <Section title="آخرین نمونه‌ها">
        {!samples.length ? (
          <Empty>
            هنوز نمونه‌ای نیست. از «ضبط نمونه» شروع کنید، فایل‌های صوتی را بارگذاری کنید، یا در «بازبینی گفتار» صدای تماس‌های واقعی را با متن درست اضافه کنید.
          </Empty>
        ) : (
          <TableWrap>
            <table className="table">
              <thead>
                <tr><th>صدا</th><th>متن درست</th><th>خودرو</th><th>برچسب</th><th>منبع</th><th></th></tr>
              </thead>
              <tbody>
                {samples.map((s) => (
                  <tr key={s.id}>
                    <td><audio controls preload="none" className="h-8 w-48" src={`/api/admin/eval/samples/${s.id}/audio`} /></td>
                    <td className="text-sm">{s.reference || <span className="text-amber-700">بدون متن</span>}</td>
                    <td className="text-sm">{s.expected_car ?? "—"}</td>
                    <td className="text-xs">{s.tags ?? ""}</td>
                    <td className="text-xs">{SOURCE[s.source] ?? s.source}{s.duration_ms ? ` · ${toFaDigits((s.duration_ms / 1000).toFixed(1))}ث` : ""}</td>
                    <td><DeleteSample id={s.id} /></td>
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
