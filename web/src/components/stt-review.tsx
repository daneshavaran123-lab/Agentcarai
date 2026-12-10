"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SttAttempt, SttDetail } from "@/lib/stt-hybrid";

export type ReviewMessage = {
  id: number;
  content: string;
  heard: string | null;
  stt: SttDetail | null;
  audio_id: number | null;
  corrected_text: string | null;
  corrected_car: string | null;
  reviewed_at: string | null;
};

const REASON: Record<string, string> = {
  error: "خطای موتور اصلی",
  empty: "موتور اصلی چیزی ننوشت",
  low_confidence: "اطمینان موتور اصلی کم بود",
  car_unclear: "نام خودرو مبهم بود",
  always: "بررسی همیشگی با دو موتور",
};

function Attempt({ label, a, used }: { label: string; a: SttAttempt; used: boolean }) {
  return (
    <div className={`rounded-lg px-2 py-1 ${used ? "bg-emerald-50" : "bg-white/60"}`}>
      <span className="text-gray-500">
        {label} ({a.name}){used ? " ✓" : ""}:{" "}
      </span>
      {a.error ? <span className="text-red-600">خطا: {a.error}</span> : <span>«{a.text || "(خالی)"}»</span>}
      <span className="ltr mr-2 inline-block text-[10px] text-gray-400">
        {a.ms}ms{typeof a.confidence === "number" ? ` · conf ${a.confidence.toFixed(2)}` : ""}
      </span>
    </div>
  );
}

/** نتیجه‌ی موتورهای گفتار، پخش صدا و فرم اصلاح برای یک پیام مشتری */
export function SttReview({ m, carListId }: { m: ReviewMessage; carListId?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(m.corrected_text ?? (m.content === "(نامفهوم)" ? "" : (m.heard ?? m.content)));
  const [car, setCar] = useState(m.corrected_car ?? "");
  const [addSample, setAddSample] = useState(Boolean(m.audio_id));
  const [pron, setPron] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const s = m.stt;

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/messages/${m.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, car, addSample, pronunciation: pron }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "ذخیره نشد");
      setMsg({
        ok: true,
        text: ["اصلاح ذخیره شد", data.sampleId && "به نمونه‌های آزمون اضافه شد", data.pronunciationAdded && "تلفظ به نام خودروها اضافه شد"]
          .filter(Boolean)
          .join("؛ "),
      });
      setOpen(false);
      router.refresh();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "خطا" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2 space-y-1 border-t border-gray-200 pt-2 text-xs" data-testid={`review-${m.id}`}>
      {m.audio_id && <audio controls preload="none" className="h-8 w-full max-w-xs" src={`/api/admin/audio/${m.audio_id}`} />}
      {s && (
        <>
          <Attempt label="موتور اصلی" a={s.primary} used={s.used === "primary"} />
          {s.secondary && <Attempt label="موتور دوم" a={s.secondary} used={s.used === "secondary"} />}
          <div className="flex flex-wrap gap-1">
            {s.reason && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-800">{REASON[s.reason] ?? s.reason}</span>}
            {s.cars === "agree" && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-800">دو موتور درباره‌ی خودرو هم‌نظر</span>}
            {s.cars === "conflict" && (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700">
                ناهم‌نظر: {s.conflictCars?.join(" / ")} (از مشتری پرسیده شد)
              </span>
            )}
          </div>
        </>
      )}
      {m.reviewed_at && (
        <div className="rounded bg-sky-50 px-2 py-1 text-sky-800">
          اصلاح مدیر: «{m.corrected_text}»{m.corrected_car ? ` — خودرو: ${m.corrected_car}` : ""}
        </div>
      )}
      {!open ? (
        <button type="button" className="text-brand-600" onClick={() => setOpen(true)}>
          {m.reviewed_at ? "ویرایش اصلاح" : "اصلاح / ثبت درست"}
        </button>
      ) : (
        <div className="space-y-2 rounded-lg bg-white p-2 shadow-sm">
          <label className="block space-y-1">
            <span className="text-gray-600">مشتری دقیقاً چه گفت؟</span>
            <input className="input text-sm" value={text} onChange={(e) => setText(e.target.value)} aria-label="متن درست" />
          </label>
          <label className="block space-y-1">
            <span className="text-gray-600">خودرویی که منظورش بود (اگر بود)</span>
            <input className="input text-sm" value={car} onChange={(e) => setCar(e.target.value)} list={carListId} aria-label="خودروی درست" placeholder="مثلاً سیتروئن C3" />
          </label>
          {car && (
            <label className="block space-y-1">
              <span className="text-gray-600">تلفظ یا املایی که موتور نوشت (برای فهم درست در دفعه‌های بعد؛ اختیاری)</span>
              <input className="input text-sm" value={pron} onChange={(e) => setPron(e.target.value)} aria-label="تلفظ" placeholder="مثلاً سی تری" />
            </label>
          )}
          <label className={`flex items-center gap-2 ${m.audio_id ? "" : "opacity-50"}`}>
            <input type="checkbox" checked={addSample} disabled={!m.audio_id} onChange={(e) => setAddSample(e.target.checked)} />
            افزودن صدا با همین متن به نمونه‌های «آزمون گفتار»
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-primary !py-1 text-xs" disabled={busy || !text.trim()} onClick={() => void save()}>
              ذخیره
            </button>
            <button type="button" className="btn-ghost !py-1 text-xs" onClick={() => setOpen(false)}>
              انصراف
            </button>
          </div>
        </div>
      )}
      {msg && <p className={msg.ok ? "text-emerald-700" : "text-red-600"}>{msg.text}</p>}
    </div>
  );
}
