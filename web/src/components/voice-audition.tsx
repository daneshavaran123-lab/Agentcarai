"use client";

import { useRef, useState } from "react";
import { VOICE_CANDIDATES, VOICE_SAMPLE_TEXT } from "@/lib/voice-candidates";

/** model برابر "piper" یعنی صدای Piper روی سرور خودمان */
type Choice = { model: string; voice: string } | null;
const PIPER = "piper";
type RowState = { status: "idle" | "loading" | "ok" | "error"; ms?: number; error?: string };

const fa = (n: number) => n.toLocaleString("fa-IR");

export function VoiceAudition({
  ready,
  piper,
  initial,
  lastError,
}: {
  /** هوش مصنوعی لیارا تنظیم شده است */
  ready: boolean;
  /** Piper و صدای Ganji روی سرور هست */
  piper: boolean;
  initial: Choice;
  lastError?: string | null;
}) {
  const [text, setText] = useState(VOICE_SAMPLE_TEXT);
  const [voices, setVoices] = useState<Record<string, string>>(() => Object.fromEntries(VOICE_CANDIDATES.map((c) => [c.model, c.voice])));
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [chosen, setChosen] = useState<Choice>(initial);
  const [custom, setCustom] = useState({ model: "", voice: "" });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [showLastError, setShowLastError] = useState(Boolean(lastError));
  const player = useRef<HTMLAudioElement | null>(null);

  async function play(model: string, voice: string) {
    setRows((r) => ({ ...r, [model]: { status: "loading" } }));
    try {
      const res = await fetch("/api/admin/voices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(model === PIPER ? { engine: PIPER, text } : { model, voice, text }),
      });
      const data = await res.json();
      if (!res.ok) throw Object.assign(new Error(data.error ?? "خطا"), { ms: data.ms });
      player.current?.pause();
      const a = new Audio(`data:${data.audio.mime};base64,${data.audio.base64}`);
      player.current = a;
      await a.play().catch(() => undefined);
      setRows((r) => ({ ...r, [model]: { status: "ok", ms: data.ms } }));
    } catch (e) {
      setRows((r) => ({ ...r, [model]: { status: "error", error: e instanceof Error ? e.message : "خطا" } }));
    }
  }

  async function choose(next: Choice) {
    setMsg(null);
    setSaving(next?.model ?? "off");
    const res = await fetch("/api/admin/voices", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next?.model === PIPER ? { engine: PIPER } : (next ?? { off: true })),
    }).finally(() => setSaving(null));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = data.error ?? "ذخیره نشد";
      if (next) setRows((r) => ({ ...r, [next.model]: { status: "error", error } }));
      return setMsg({ ok: false, text: error });
    }
    setShowLastError(false);
    setChosen(data.tts === "liara" ? data.liaraTts : data.tts === PIPER ? { model: PIPER, voice: "" } : null);
    setMsg({ ok: true, text: next ? "ذخیره شد؛ از همین حالا دستیار با این صدا جواب می‌دهد." : "صدا خاموش شد؛ جواب‌ها نوشته نشان داده می‌شوند." });
  }

  const row = (model: string, label: string, costK: number | null, note?: string, opts: { noVoice?: boolean; disabled?: boolean } = {}) => {
    const st = rows[model] ?? { status: "idle" };
    const voice = voices[model] ?? "";
    const isChosen = chosen?.model === model && (chosen.voice || "") === voice;
    return (
      <li key={model} className="flex flex-wrap items-center gap-2 border-b border-gray-100 py-3 last:border-0">
        <div className="min-w-48 flex-1 text-sm">
          <div className="font-medium">
            {label} {isChosen && <span className="mr-1 rounded bg-green-100 px-2 text-xs text-green-800">صدای فعلی</span>}
          </div>
          <div className="ltr text-right text-xs text-gray-500">{model}</div>
          {costK !== null && <div className="text-xs text-gray-500">حدود {fa(costK)} هزار تومان برای هر گفت‌وگو (تخمینی)</div>}
          {note && <div className={`text-xs ${opts.disabled ? "text-gray-500" : "text-blue-700"}`}>{note}</div>}
          {st.status === "error" && <div className="text-xs text-red-600">{st.error}</div>}
          {st.status === "ok" && st.ms !== undefined && <div className="text-xs text-gray-500">ساخت صدا: {fa(Math.round(st.ms / 100) / 10)} ثانیه</div>}
        </div>
        {!opts.noVoice && (
          <input
            className="input ltr w-32 !py-1 text-xs"
            placeholder="صدا (اختیاری)"
            value={voice}
            onChange={(e) => setVoices((v) => ({ ...v, [model]: e.target.value }))}
          />
        )}
        <button type="button" className="btn-ghost text-sm" disabled={st.status === "loading" || opts.disabled} onClick={() => void play(model, voice)}>
          {st.status === "loading" ? "در حال ساخت…" : "▶ پخش"}
        </button>
        <button type="button" className="btn-primary text-sm" disabled={isChosen || saving !== null || opts.disabled} onClick={() => void choose({ model, voice })}>
          {saving === model ? "در حال امتحان…" : "همین را بگذار"}
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {showLastError && lastError && (
        <div className="card border-red-200 bg-red-50 text-sm leading-7 text-red-800">
          صدای فعلی در تماس‌ها کار نکرد و دستیار بی‌صدا جواب داد. خطا: <span className="ltr inline-block">{lastError}</span>
          <br />
          یک صدای دیگر را «پخش» کنید و اگر فارسی را خوب خواند، «همین را بگذار» را بزنید.
        </div>
      )}
      <div className="card space-y-2 text-sm">
        <label className="block space-y-1">
          <span className="font-medium">جمله‌ی نمونه</span>
          <textarea className="input min-h-20" value={text} maxLength={400} onChange={(e) => setText(e.target.value)} />
        </label>
        <p className="text-xs leading-6 text-gray-500">
          روی «پخش» هر مدل بزنید و گوش کنید کدام فارسی را درست و طبیعی می‌خواند. هر بار پخش چند تومان هزینه دارد. اگر خطا داد، آن مدل را کنار بگذارید یا در
          خانه‌ی «صدا» نام صدای دیگری بنویسید. «همین را بگذار» هم اول یک جمله‌ی کوتاه را امتحان می‌کند و صدایی را که کار نکند ذخیره نمی‌کند.
        </p>
      </div>
      <ul className="card">
        {row(
          PIPER,
          "Piper – فارسی (Ganji)",
          null,
          piper
            ? "روی سرور خودمان؛ بدون کلید API و بدون هزینه‌ی هر گفت‌وگو"
            : "روی این سرور نصب نیست؛ بعد از استقرار تازه از گیت‌هاب اضافه می‌شود",
          { noVoice: true, disabled: !piper },
        )}
      </ul>
      {ready ? (
        <>
          <h2 className="font-bold">صداهای هوش مصنوعی لیارا</h2>
          <ul className="card">
            {VOICE_CANDIDATES.map((c) => row(c.model, c.label, c.costK, c.note))}
            {custom.model.trim() && row(custom.model.trim(), "مدل دیگر", null)}
          </ul>
          <div className="card flex flex-wrap items-end gap-2 text-sm">
            <label className="flex-1 space-y-1">
              <span className="font-medium">مدل دیگر (شناسه از فهرست لیارا)</span>
              <input className="input ltr" placeholder="qwen/qwen3-tts-1.7b" value={custom.model} onChange={(e) => setCustom({ ...custom, model: e.target.value })} />
            </label>
          </div>
        </>
      ) : (
        <div className="card text-sm leading-7">
          برای امتحان صداهای هوش مصنوعی لیارا، در لیارا ← برنامه ← «متغیرهای محیطی» دو متغیر <span className="ltr">LIARA_AI_URL</span> و{" "}
          <span className="ltr">LIARA_AI_KEY</span> را بگذارید.
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-ghost text-sm" disabled={!chosen || saving !== null} onClick={() => void choose(null)}>
          خاموش کردن صدا
        </button>
        {msg && <span className={`text-sm ${msg.ok ? "text-green-700" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
