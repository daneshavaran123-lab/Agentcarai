import { aiStatus, canStoreKeys } from "@/lib/ai-services";
import { DB_HELP, checkDb } from "@/lib/health";
import { presetInfo } from "@/lib/providers/http";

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
export default async function StatusPage() {
  const db = await checkDb();
  const help = DB_HELP[db.state];
  const ai = db.state === "ok" ? await aiStatus().catch(() => null) : null;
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
          </>
        )}
      </ul>
      <p className="text-xs text-gray-500">
        بررسی از بیرون: <span className="ltr">/api/health</span> (فقط ok و نوع مشکل پایگاه داده را نشان می‌دهد).
      </p>
    </div>
  );
}
