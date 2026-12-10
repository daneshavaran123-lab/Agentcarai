import Link from "next/link";
import { Empty, PageHeader, Section, StatCard } from "@/components/ui";
import { SttReview, type ReviewMessage } from "@/components/stt-review";
import { requireAdmin } from "@/lib/auth";
import { jalaliDateTimeShort } from "@/lib/calendar";
import { q, q1 } from "@/lib/db";
import { channelLabel } from "@/lib/labels";
import { toFaDigits } from "@/lib/persian";
import { carNameList } from "@/lib/cars/names";
import { getAiSettings } from "@/lib/ai-services";

const FILTERS: Record<string, { label: string; sql: string }> = {
  todo: {
    label: "نیاز به بازبینی",
    sql: `m.reviewed_at IS NULL AND (m.stt ? 'secondary' OR m.content = '(نامفهوم)' OR m.heard IS NOT NULL)`,
  },
  conflict: { label: "ناهم‌نظری دو موتور", sql: `m.stt->>'cars' = 'conflict'` },
  recheck: { label: "بررسی با موتور دوم", sql: `m.stt ? 'secondary'` },
  unheard: { label: "نامفهوم", sql: `m.content = '(نامفهوم)'` },
  done: { label: "اصلاح‌شده", sql: `m.reviewed_at IS NOT NULL` },
  all: { label: "همه", sql: "true" },
};

const BASE = `FROM call_messages m JOIN calls c ON c.id = m.call_id
  WHERE m.role = 'user' AND (m.stt IS NOT NULL OR m.audio_id IS NOT NULL)`;

function pct(n: number, d: number) {
  return d ? `${toFaDigits(Math.round((n / d) * 1000) / 10)}٪` : "—";
}
const sec = (ms: number | null | undefined) => (ms == null ? "—" : `${toFaDigits((ms / 1000).toFixed(1))} ث`);

export default async function ReviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const f = typeof sp.f === "string" && sp.f in FILTERS ? sp.f : "todo";

  const [rows, counts, live, confirm, settings, carNames] = await Promise.all([
    q<ReviewMessage & { call_id: string; created_at: string; channel: string; source: string | null }>(
      `SELECT m.id, m.call_id, m.content, m.heard, m.stt, m.audio_id, m.corrected_text, m.corrected_car, m.reviewed_at,
              m.created_at, c.channel, c.source
         ${BASE} AND ${FILTERS[f].sql} ORDER BY m.id DESC LIMIT 100`,
    ),
    q1<Record<string, number>>(
      `SELECT ${Object.entries(FILTERS)
        .map(([k, v]) => `count(*) FILTER (WHERE ${v.sql})::int AS ${k}`)
        .join(", ")} ${BASE}`,
    ),
    q1<{
      n: number;
      recheck: number;
      conflict: number;
      unheard: number;
      stt50: number | null;
      stt90: number | null;
      llm50: number | null;
      llm90: number | null;
      tts50: number | null;
      tts90: number | null;
    }>(
      `SELECT count(*) FILTER (WHERE m.role = 'user' AND m.stt IS NOT NULL)::int AS n,
              count(*) FILTER (WHERE m.stt ? 'secondary')::int AS recheck,
              count(*) FILTER (WHERE m.stt->>'cars' = 'conflict')::int AS conflict,
              count(*) FILTER (WHERE m.role = 'user' AND m.content = '(نامفهوم)')::int AS unheard,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY m.stt_ms) AS stt50,
              percentile_cont(0.9) WITHIN GROUP (ORDER BY m.stt_ms) AS stt90,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY m.llm_ms) AS llm50,
              percentile_cont(0.9) WITHIN GROUP (ORDER BY m.llm_ms) AS llm90,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY m.tts_ms) AS tts50,
              percentile_cont(0.9) WITHIN GROUP (ORDER BY m.tts_ms) AS tts90
         FROM call_messages m WHERE m.created_at > now() - interval '7 days'`,
    ),
    q1<{ asked: number; confirmed: number }>(
      `SELECT count(*) FILTER (WHERE tool_result->>'status' = 'needs_confirmation')::int AS asked,
              count(*) FILTER (WHERE tool_result->>'confirmed' = 'true' AND tool_result->>'ok' = 'true')::int AS confirmed
         FROM call_messages WHERE role = 'tool' AND created_at > now() - interval '7 days'`,
    ),
    getAiSettings(),
    carNameList(),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="بازبینی گفتار"
        description="آنچه موتورهای تبدیل گفتار شنیدند، با صدای مشتری. خطاها را اصلاح کنید تا به نمونه‌های آزمون و نام خودروها اضافه شود."
        actions={<Link href="/admin/eval" className="btn-ghost">آزمون گفتار</Link>}
      />

      {!settings.keepAudio && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          نگه‌داری صدای مشتری خاموش است؛ فقط متن‌ها دیده می‌شوند. برای شنیدن صدا و ساختن نمونه‌ی آزمون از تماس‌های واقعی، در{" "}
          <Link className="underline" href="/admin/ai">سرویس‌های هوش مصنوعی</Link> روشنش کنید (و در خوشامد به مشتری اطلاع دهید).
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="پیام صوتی (۷ روز)" value={toFaDigits(live?.n ?? 0)} />
        <StatCard label="بررسی با موتور دوم" value={pct(live?.recheck ?? 0, live?.n ?? 0)} hint={`${toFaDigits(live?.conflict ?? 0)} ناهم‌نظری درباره‌ی خودرو`} />
        <StatCard label="نامفهوم" value={pct(live?.unheard ?? 0, (live?.n ?? 0) + (live?.unheard ?? 0))} />
        <StatCard label="سؤال تأیید پیش از ثبت" value={toFaDigits(confirm?.asked ?? 0)} hint={`${toFaDigits(confirm?.confirmed ?? 0)} مورد با «بله»ی مشتری ثبت شد`} />
        <StatCard label="زمان گفتار به متن" value={sec(live?.stt50)} hint={`۹۰٪ زیر ${sec(live?.stt90)}`} />
        <StatCard label="زمان پاسخ مدل" value={sec(live?.llm50)} hint={`۹۰٪ زیر ${sec(live?.llm90)}`} />
        <StatCard label="زمان ساخت صدا" value={sec(live?.tts50)} hint={`۹۰٪ زیر ${sec(live?.tts90)}`} />
        <StatCard label="اصلاح‌شده" value={toFaDigits(counts?.done ?? 0)} />
      </div>

      <div className="flex flex-wrap gap-2">
        {Object.entries(FILTERS).map(([k, v]) => (
          <Link key={k} href={`/admin/review?f=${k}`} className={`rounded-full px-3 py-1 text-sm ${k === f ? "bg-brand-600 text-white" : "bg-gray-100"}`}>
            {v.label} ({toFaDigits(counts?.[k] ?? 0)})
          </Link>
        ))}
      </div>

      <datalist id="car-names">
        {carNames.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <Section title={FILTERS[f].label}>
        {!rows.length ? (
          <Empty>موردی نیست.</Empty>
        ) : (
          <ul className="space-y-3">
            {rows.map((m) => (
              <li key={m.id} className="rounded-xl bg-gray-50 p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
                  <span>
                    {jalaliDateTimeShort(m.created_at)} — {channelLabel(m.channel, m.source)}
                  </span>
                  <Link className="text-brand-600" href={`/admin/calls/${m.call_id}`}>
                    مشاهده‌ی تماس
                  </Link>
                </div>
                <div className="mt-1 leading-7">
                  {m.content}
                  {m.heard && m.heard !== m.content && <span className="mr-2 text-xs text-gray-500">(شنیده‌شده: {m.heard})</span>}
                </div>
                <SttReview m={m} carListId="car-names" />
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
