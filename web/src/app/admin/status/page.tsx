import { aiStatus, canStoreKeys } from "@/lib/ai-services";
import { DB_HELP, checkDb } from "@/lib/health";
import { presetInfo } from "@/lib/providers/http";
import { piperInstall } from "@/lib/providers/piper";
import { diagnoseAi, type Diagnosis } from "@/lib/ai-diagnose";
import { lastAiErrors } from "@/lib/ai-errors";

export const dynamic = "force-dynamic";

function Row({ ok, title, detail }: { ok: boolean | "warn"; title: string; detail?: React.ReactNode }) {
  const icon = ok === true ? "✅" : ok === "warn" ? "⚠️" : "❌";
  return (
    <li className="flex gap-3 border-b border-gray-100 py-3 last:border-0">
      <span aria-hidden>{icon}</span>
      <div className="min-w-0 text-sm leading-7">
        <div className="font-medium">{title}</div>
        {detail && <div className="text-gray-600">{detail}</div>}
      </div>
    </li>
  );
}

/** وضعیت سرور: پایگاه داده، متغیرهای لازم و سرویس‌ها؛ حتی وقتی پایگاه داده وصل نیست باز می‌شود */
const sec = (ms: number) => `${(Math.round(ms / 100) / 10).toLocaleString("fa-IR")} ثانیه`;

/** نتیجه‌ی «آزمایش اتصال»: یک درخواست واقعی به هر سرویس */
function DiagnosisList({ d }: { d: Diagnosis }) {
  return (
    <ul className="card">
      {d.llm ? (
        <Row ok={d.llm.ok} title={`مدل زبانی (${d.llm.model || d.llm.name}) — ${sec(d.llm.ms)}`} detail={<span className="break-words">{d.llm.detail}</span>} />
      ) : (
        <Row ok="warn" title="مدل زبانی: حالت نمایشی؛ چیزی برای آزمایش نیست" />
      )}
      {d.stt ? (
        <Row ok={d.stt.ok} title={`گفتار به متن (${d.stt.name}) — ${sec(d.stt.ms)}`} detail={<span className="break-words">{d.stt.detail}</span>} />
      ) : (
        <Row ok="warn" title="گفتار به متن: ندارد" />
      )}
      {d.tts && <Row ok={d.tts.ok} title={`صدا (${d.tts.name}) — ${sec(d.tts.ms)}`} detail={<span className="break-words">{d.tts.detail}</span>} />}
      {d.models && (
        <Row
          ok={d.models.ok && !d.models.missing.length ? true : d.models.ok ? false : "warn"}
          title={`فهرست مدل‌های سرویس لیارا: ${d.models.detail}`}
          detail={
            d.models.missing.length ? (
              <>
                این مدل در فهرست سرویس شما نیست: <span className="ltr">{d.models.missing.join("، ")}</span>
                {d.models.sample.length > 0 && (
                  <div className="ltr mt-1 text-xs text-gray-500">{d.models.sample.join(" · ")}</div>
                )}
              </>
            ) : !d.models.ok ? (
              <span className="break-words">نشد فهرست را گرفت (شاید سرویس این مسیر را ندارد): {d.models.detail}</span>
            ) : undefined
          }
        />
      )}
    </ul>
  );
}

export default async function StatusPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const testNow = (await searchParams).test === "1";
  const db = await checkDb();
  const help = DB_HELP[db.state];
  const ai = db.state === "ok" ? await aiStatus().catch(() => null) : null;
  const piper = piperInstall();
  const diag = testNow && db.state === "ok" ? await diagnoseAi().catch(() => null) : null;
  const errors = lastAiErrors();
  const ago = (m: number) => {
    return m < 1 ? "همین الان" : m < 60 ? `${m.toLocaleString("fa-IR")} دقیقه پیش` : `${Math.round(m / 60).toLocaleString("fa-IR")} ساعت پیش`;
  };
  const LABEL = { llm: "مدل زبانی", stt: "گفتار به متن", tts: "صدا" } as const;
  const env = (k: string) => Boolean(process.env[k]?.trim());
  const preset = presetInfo();
  // سرویس آماده فقط وقتی اثر دارد که در پنل «تنظیمات سرور» انتخاب شده باشد
  const panelOverrides = (preset.liara === "ok" || preset.ditfa) && ai && !ai.llm.mock && ai.llm.id !== "env";

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className="text-xl font-bold">وضعیت سرور</h1>
      <ul className="card">
        <Row
          ok={db.state === "ok"}
          title={`پایگاه داده: ${help.title}`}
          detail={
            db.state === "ok" ? (
              `${db.ms} میلی‌ثانیه`
            ) : (
              <>
                {help.fix}
                {db.code && <span className="ltr mr-1 inline-block rounded bg-gray-100 px-1 text-xs">{db.code}</span>}
              </>
            )
          }
        />
        <Row
          ok={env("SESSION_SECRET") ? true : "warn"}
          title="SESSION_SECRET"
          detail={env("SESSION_SECRET") ? undefined : "یک رشته‌ی تصادفی بلند بگذارید تا ورود به پنل امن‌تر باشد."}
        />
        <Row
          ok={canStoreKeys() ? true : "warn"}
          title="SETTINGS_SECRET"
          detail={canStoreKeys() ? undefined : "بدون آن کلید سرویس‌های هوش مصنوعی را نمی‌شود در پنل ذخیره کرد."}
        />
        <Row
          ok={process.env.COOKIE_SECURE === "true" ? true : "warn"}
          title="COOKIE_SECURE"
          detail={process.env.COOKIE_SECURE === "true" ? undefined : "روی سایت HTTPS مقدار true بگذارید."}
        />
        {preset.liara && (
          <Row
            ok={preset.liara === "ok"}
            title={`هوش مصنوعی لیارا: ${preset.liara === "ok" ? "نشانی و کلید گذاشته شده" : "ناقص"}`}
            detail={
              preset.liara === "no_url"
                ? "LIARA_AI_KEY هست ولی LIARA_AI_URL نیست؛ نشانی پایه را از پنل هوش مصنوعی لیارا کپی کنید و بگذارید."
                : preset.liara === "no_key"
                  ? "LIARA_AI_URL هست ولی LIARA_AI_KEY نیست؛ کلید را از پنل هوش مصنوعی لیارا بسازید و بگذارید."
                  : undefined
            }
          />
        )}
        {ai && (
          <>
            <Row
              ok={ai.llm.mock ? "warn" : panelOverrides ? "warn" : true}
              title={`مدل زبانی: ${ai.llm.mock ? "حالت نمایشی (هنوز وصل نشده)" : `${ai.llm.name}${ai.llm.model ? ` · ${ai.llm.model}` : ""}`}`}
              detail={
                ai.llm.mock
                  ? "پنل ← سرویس‌های هوش مصنوعی ← مدل زبانی و کلیدش را وارد کنید، یا LIARA_AI_URL و LIARA_AI_KEY را در لیارا بگذارید."
                  : panelOverrides
                    ? "در پنل ← سرویس‌های هوش مصنوعی، «مدل زبانی فعال» روی موتور دیگری است؛ برای استفاده از متغیرهای لیارا آن را روی «تنظیمات سرور» بگذارید."
                    : undefined
              }
            />
            <Row
              ok={ai.stt ? true : "warn"}
              title={`گفتار به متن: ${ai.stt ?? "ندارد"}`}
              detail={
                !ai.stt
                  ? "بدون آن فقط گفت‌وگوی متنی هست (دکمه‌ی تماس صوتی نمایش داده نمی‌شود)."
                  : preset.liara === "ok" && ai.sttId !== "env"
                    ? "در پنل ← سرویس‌های هوش مصنوعی، «موتور اصلی» گفتار روی موتور دیگری است؛ برای لیارا آن را روی «تنظیمات سرور» بگذارید."
                    : undefined
              }
            />
            <Row ok={ai.tts ? true : "warn"} title={`متن به گفتار: ${ai.tts ?? "ندارد"}`} />
            <Row
              ok={piper ? true : ai.ttsId === "piper" ? false : "warn"}
              title={piper ? `Piper (صدای روی سرور): نصب است · ${piper.voice}` : "Piper (صدای روی سرور): نصب نیست"}
              detail={piper ? "در «امتحان صدا» قابل انتخاب است." : "پوشه‌ی piper همراه برنامه نیست؛ با گردش‌کار استقرار گیت‌هاب دوباره منتشر کنید."}
            />
          </>
        )}
      </ul>
      {Object.keys(errors).length > 0 && (
        <div className="space-y-2">
          <h2 className="font-bold">آخرین خطاها در گفت‌وگوهای واقعی</h2>
          <ul className="card">
            {(Object.keys(errors) as (keyof typeof LABEL)[]).map((k) => (
              <Row key={k} ok={false} title={`${LABEL[k]} — ${ago(errors[k]!.minutesAgo)}`} detail={<span className="ltr block break-words text-left text-xs">{errors[k]!.message}</span>} />
            ))}
          </ul>
        </div>
      )}
      {db.state === "ok" && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-bold">آزمایش اتصال به هوش مصنوعی</h2>
            <a className="btn-primary text-sm" href="/admin/status?test=1">
              {testNow ? "دوباره آزمایش کن" : "آزمایش اتصال"}
            </a>
          </div>
          {!testNow && <p className="text-xs text-gray-500">یک «سلام» واقعی به مدل و نیم ثانیه سکوت به گفتار به متن می‌فرستد و متن خطا را، اگر بود، نشان می‌دهد. چند تومان هزینه دارد.</p>}
          {testNow && (diag ? <DiagnosisList d={diag} /> : <p className="text-sm text-red-600">آزمایش انجام نشد.</p>)}
        </div>
      )}
      <p className="text-xs text-gray-500">
        بررسی از بیرون: <span className="ltr">/api/health</span> (فقط ok و نوع مشکل پایگاه داده را نشان می‌دهد).
      </p>
    </div>
  );
}
