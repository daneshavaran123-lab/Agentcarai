"use client";

import { useRef, useState } from "react";
import { ENGINE_FIELDS, KIND_LABEL, PROVIDER_LABEL } from "@/lib/ai-fields";
import type { PublicAiSettings, PublicEngine, ServiceKind } from "@/lib/ai-services";
import { useWavRecorder } from "./use-wav-recorder";

type EnvInfo = { stt: string | null; llm: string; tts: string | null; /** Piper روی سرور نصب است */ piper?: boolean };

const PRESETS: Record<ServiceKind, { provider: string; label: string; config: Record<string, string> }[]> = {
  stt: [
    { provider: "http", label: "سرویس ابری HTTP", config: { FILE_FIELD: "file", RESPONSE_PATH: "text" } },
    { provider: "openai", label: "سازگار با OpenAI (Whisper یا مدل متن‌باز روی سرور خودتان)", config: { MODEL: "whisper-1", PROMPT: "auto" } },
    { provider: "chat", label: "مدل چتی که صدا می‌شنود (مثل Gemini در هوش مصنوعی لیارا)", config: { MODEL: "google/gemini-3-flash-preview", PROMPT: "auto" } },
  ],
  llm: [{ provider: "openai", label: "سازگار با OpenAI", config: { TOOL_MODE: "json" } }],
  tts: [
    { provider: "http", label: "سرویس ابری HTTP", config: { RESPONSE_TYPE: "audio" } },
    { provider: "openai", label: "سازگار با OpenAI (مثلاً Piper روی سرور خودتان)", config: {} },
  ],
};

export function AiServicesForm({ initial, canStoreKeys, envInfo }: { initial: PublicAiSettings; canStoreKeys: boolean; envInfo: EnvInfo }) {
  const [s, setS] = useState(initial);
  const [savedJson, setSavedJson] = useState(JSON.stringify(initial));
  const [keys, setKeys] = useState<Record<string, string | null>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(s) !== savedJson || Object.keys(keys).length > 0;

  const set = (patch: Partial<PublicAiSettings>) => setS((p) => ({ ...p, ...patch }));
  const update = (id: string, patch: Partial<PublicEngine>) =>
    setS((p) => ({ ...p, engines: p.engines.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));

  function add(kind: ServiceKind, provider: string, config: Record<string, string>) {
    let n = 1;
    while (s.engines.some((e) => e.id === `${kind}-${n}`)) n++;
    const id = `${kind}-${n}`;
    set({ engines: [...s.engines, { id, name: `${KIND_LABEL[kind]} ${n}`, kind, provider, config: { ...config }, hasKey: false }] });
  }

  async function save() {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/ai", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: s, keys }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "ذخیره نشد");
      setS(data.settings);
      setSavedJson(JSON.stringify(data.settings));
      setKeys({});
      setMsg({ ok: true, text: "ذخیره شد؛ از همین حالا در تماس‌ها استفاده می‌شود." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "ذخیره نشد" });
    } finally {
      setSaving(false);
    }
  }

  const options = (kind: ServiceKind, extra: { v: string; l: string }[]) => [
    ...extra,
    ...s.engines.filter((e) => e.kind === kind).map((e) => ({ v: e.id, l: e.name })),
  ];
  const envLabel = (name: string | null) => (name ? `تنظیمات سرور (${name})` : "تنظیمات سرور (تنظیم نشده)");

  return (
    <div className="space-y-6">
      {!canStoreKeys && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
          برای ذخیره‌ی کلید API در پنل، متغیر SESSION_SECRET (یا SETTINGS_SECRET) باید روی سرور تنظیم شده باشد.
        </p>
      )}

      {(["stt", "llm", "tts"] as const).map((kind) => (
        <section key={kind} className="card space-y-4">
          <h2 className="text-lg font-bold">{KIND_LABEL[kind]}</h2>

          {kind === "stt" && (
            <div className="grid gap-3 rounded-xl bg-gray-50 p-4 text-sm md:grid-cols-2">
              <label className="space-y-1">
                <span className="font-medium">موتور اصلی</span>
                <select className="input" value={s.sttPrimary} onChange={(e) => set({ sttPrimary: e.target.value })}>
                  {options("stt", [{ v: "env", l: envLabel(envInfo.stt) }, { v: "none", l: "هیچ (فقط نوشتاری)" }]).map((o) => (
                    <option key={o.v} value={o.v}>{o.l}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">موتور دوم برای بررسی دوباره</span>
                <select className="input" value={s.sttSecondary} onChange={(e) => set({ sttSecondary: e.target.value })}>
                  {options("stt", [{ v: "", l: "ندارد" }, { v: "env", l: envLabel(envInfo.stt) }]).map((o) => (
                    <option key={o.v} value={o.v}>{o.l}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">چه وقت موتور دوم بررسی کند</span>
                <select className="input" value={s.sttRecheck} onChange={(e) => set({ sttRecheck: e.target.value as PublicAiSettings["sttRecheck"] })}>
                  <option value="uncertain">فقط وقتی نتیجه نامطمئن یا نام خودرو مبهم است (پیشنهادی)</option>
                  <option value="always">همیشه، هم‌زمان با موتور اصلی (دقیق‌تر، پرهزینه‌تر)</option>
                  <option value="off">هرگز</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-medium">حداقل اطمینان موتور اصلی (۰ تا ۱)</span>
                <input
                  className="input ltr"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={s.sttMinConfidence}
                  onChange={(e) => set({ sttMinConfidence: Number(e.target.value) })}
                />
                <span className="text-xs text-gray-500">فقط برای سرویس‌هایی که میزان اطمینان برمی‌گردانند</span>
              </label>
            </div>
          )}
          {kind === "llm" && (
            <label className="block max-w-md space-y-1 text-sm">
              <span className="font-medium">مدل زبانی فعال</span>
              <select className="input" value={s.llm} onChange={(e) => set({ llm: e.target.value })}>
                {options("llm", [{ v: "env", l: envLabel(envInfo.llm) }]).map((o) => (
                  <option key={o.v} value={o.v}>{o.l}</option>
                ))}
              </select>
            </label>
          )}
          {kind === "tts" && (
            <label className="block max-w-md space-y-1 text-sm">
              <span className="font-medium">صدای فعال</span>
              <select className="input" value={s.tts} onChange={(e) => set({ tts: e.target.value })}>
                {options("tts", [
                  { v: "env", l: envLabel(envInfo.tts) },
                  { v: "none", l: "بدون صدا" },
                  ...(s.liaraTts ? [{ v: "liara", l: `صدای لیارا (${s.liaraTts.model}) — از «امتحان صدا»` }] : []),
                  ...(envInfo.piper || s.tts === "piper" ? [{ v: "piper", l: "Piper – فارسی (Ganji)، روی سرور خودمان" }] : []),
                ]).map((o) => (
                  <option key={o.v} value={o.v}>{o.l}</option>
                ))}
              </select>
            </label>
          )}

          {(kind === "stt" ? envInfo.stt : kind === "llm" ? envInfo.llm : envInfo.tts) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-gray-300 p-3 text-sm">
              <span>
                تنظیمات سرور: <b>{kind === "stt" ? envInfo.stt : kind === "llm" ? envInfo.llm : envInfo.tts}</b>
                <span className="text-xs text-gray-500"> (از متغیرهای {kind.toUpperCase()}_*)</span>
              </span>
              <EngineTest kind={kind} id="env" disabled={false} />
            </div>
          )}

          {s.engines
            .filter((e) => e.kind === kind)
            .map((e) => {
              const isNew = !JSON.parse(savedJson).engines.some((x: PublicEngine) => x.id === e.id);
              return (
                <div key={e.id} className="space-y-3 rounded-xl border border-gray-200 p-4" data-testid={`engine-${e.id}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <input className="input !w-56 font-medium" value={e.name} onChange={(ev) => update(e.id, { name: ev.target.value })} aria-label="نام" />
                    <span className="ltr rounded bg-gray-100 px-2 py-1 text-xs">{e.id}</span>
                    <span className="text-xs text-gray-500">{PROVIDER_LABEL[`${kind}:${e.provider}`]}</span>
                    <button
                      type="button"
                      className="btn-ghost mr-auto !py-1 text-xs text-red-600"
                      onClick={() => set({ engines: s.engines.filter((x) => x.id !== e.id) })}
                    >
                      حذف
                    </button>
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    {(ENGINE_FIELDS[`${kind}:${e.provider}`] ?? []).map((f) => (
                      <label key={f.key} className={`space-y-1 text-xs ${f.long ? "md:col-span-2" : ""}`}>
                        <span className="text-gray-600">{f.label}</span>
                        <input
                          className="input ltr text-sm"
                          value={e.config[f.key] ?? ""}
                          placeholder={f.placeholder}
                          aria-label={f.key}
                          onChange={(ev) => update(e.id, { config: { ...e.config, [f.key]: ev.target.value } })}
                        />
                      </label>
                    ))}
                    {e.provider !== "mock" && (
                      <label className="space-y-1 text-xs">
                        <span className="text-gray-600">کلید API</span>
                        <input
                          className="input ltr text-sm"
                          type="password"
                          autoComplete="off"
                          aria-label="API_KEY"
                          placeholder={e.hasKey && keys[e.id] !== null ? "ذخیره شده — برای تغییر بنویسید" : "کلید API (اختیاری)"}
                          value={typeof keys[e.id] === "string" ? (keys[e.id] as string) : ""}
                          onChange={(ev) => setKeys((k) => ({ ...k, [e.id]: ev.target.value }))}
                        />
                        {e.hasKey && (
                          <button type="button" className="text-red-600" onClick={() => setKeys((k) => ({ ...k, [e.id]: null }))}>
                            {keys[e.id] === null ? "کلید بعد از ذخیره حذف می‌شود" : "حذف کلید"}
                          </button>
                        )}
                      </label>
                    )}
                  </div>
                  <EngineTest kind={kind} id={e.id} disabled={isNew || dirty} />
                </div>
              );
            })}

          <div className="flex flex-wrap gap-2">
            {PRESETS[kind].map((p) => (
              <button key={p.provider} type="button" className="btn-ghost text-sm" onClick={() => add(kind, p.provider, p.config)}>
                + {p.label}
              </button>
            ))}
          </div>
        </section>
      ))}

      <section className="card space-y-3">
        <h2 className="text-lg font-bold">نگه‌داری صدا برای بازبینی خطاها</h2>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={s.keepAudio} onChange={(e) => set({ keepAudio: e.target.checked })} aria-label="نگه‌داری صدا" />
          صدای مشتری در هر نوبت ذخیره شود تا در «بازبینی گفتار» شنیده و اصلاح شود و از تماس‌های واقعی نمونه‌ی آزمون ساخته شود
        </label>
        <label className="flex items-center gap-2 text-sm">
          پاک شدن خودکار بعد از
          <input
            className="input ltr !w-20"
            type="number"
            min={1}
            max={365}
            value={s.audioDays}
            onChange={(e) => set({ audioDays: Number(e.target.value) })}
            aria-label="روز نگه‌داری"
          />
          روز (نمونه‌هایی که به آزمون اضافه شوند جدا می‌مانند)
        </label>
        <p className="text-xs text-gray-500">
          اگر روشن است، در متن خوشامد (تنظیمات) به مشتری بگویید «برای بهبود کیفیت، مکالمه ضبط می‌شود».
        </p>
      </section>

      <div className="sticky bottom-0 flex items-center gap-3 border-t border-gray-200 bg-white/90 py-3 backdrop-blur">
        <button className="btn-primary" disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? "در حال ذخیره…" : "ذخیره"}
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
        {dirty && !msg && <span className="text-xs text-gray-500">تغییرات ذخیره نشده؛ برای آزمایش اول ذخیره کنید</span>}
      </div>
    </div>
  );
}

/** آزمایش سریع یک سرویس ذخیره‌شده */
function EngineTest({ kind, id, disabled }: { kind: ServiceKind; id: string; disabled: boolean }) {
  const rec = useWavRecorder();
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function sendAudio(blob: Blob, name: string) {
    const f = new FormData();
    f.set("kind", "stt");
    f.set("id", id);
    f.set("audio", blob, name);
    await run(fetch("/api/admin/ai/test", { method: "POST", body: f }));
  }
  async function run(p: Promise<Response>) {
    setBusy(true);
    setOut(null);
    try {
      const data = await (await p).json();
      if (!data.ok) throw new Error(data.error ?? "خطا");
      const ms = `${(data.ms / 1000).toFixed(1)} ثانیه`;
      if (data.audio) {
        void new Audio(`data:${data.audio.mime};base64,${data.audio.base64}`).play();
        setOut({ ok: true, text: `صدا ساخته و پخش شد (${ms})` });
      } else {
        const conf = typeof data.confidence === "number" ? ` — اطمینان ${data.confidence.toFixed(2)}` : "";
        setOut({ ok: true, text: `«${data.text || "(خالی)"}» (${ms}${conf})` });
      }
    } catch (e) {
      setOut({ ok: false, text: e instanceof Error ? e.message : "خطا" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {kind === "stt" ? (
          <>
            <button
              type="button"
              className="btn-ghost !py-1 text-xs"
              disabled={disabled || busy}
              onClick={async () => {
                if (!rec.recording) return void rec.start();
                const r = await rec.stop();
                if (r) await sendAudio(r.blob, "test.wav");
              }}
            >
              {rec.recording ? "⏹ پایان ضبط و آزمایش" : "🎙 ضبط و آزمایش"}
            </button>
            <button type="button" className="btn-ghost !py-1 text-xs" disabled={disabled || busy} onClick={() => fileRef.current?.click()}>
              فایل صوتی…
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void sendAudio(f, f.name);
                e.target.value = "";
              }}
            />
            {rec.recording && <span className="h-2 w-24 overflow-hidden rounded bg-gray-200"><span className="block h-full bg-red-500" style={{ width: `${rec.level * 100}%` }} /></span>}
          </>
        ) : (
          <>
            <input
              className="input !w-64 text-xs"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={kind === "llm" ? "پیام آزمایشی (اختیاری)" : "متن آزمایشی (اختیاری)"}
            />
            <button
              type="button"
              className="btn-ghost !py-1 text-xs"
              disabled={disabled || busy}
              onClick={() =>
                void run(fetch("/api/admin/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, id, text }) }))
              }
            >
              {kind === "llm" ? "آزمایش پاسخ" : "آزمایش صدا"}
            </button>
          </>
        )}
        {busy && <span className="text-xs text-gray-500">در حال آزمایش…</span>}
      </div>
      {rec.error && <p className="text-xs text-red-600">{rec.error}</p>}
      {out && <p className={`text-xs ${out.ok ? "text-emerald-700" : "text-red-600"}`} data-testid="engine-test-result">{out.text}</p>}
    </div>
  );
}
