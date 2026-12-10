"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useWavRecorder } from "./use-wav-recorder";

const fileKey = (name: string) =>
  (name.split(/[\\/]/).pop() ?? name)
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

type ManifestRow = { file: string; text: string; car: string; tags: string };

/** افزودن گروهی فایل‌های صوتی، با فهرست اختیاری (اکسل/CSV: فایل، متن، خودرو، برچسب) */
export function EvalUpload() {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [manifest, setManifest] = useState<ManifestRow[] | null>(null);
  const [tags, setTags] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function loadManifest(f: File) {
    setStatus(null);
    const form = new FormData();
    form.set("file", f);
    const res = await fetch("/api/admin/eval/manifest", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) {
      setManifest(null);
      setStatus({ ok: false, text: data.error ?? "فهرست خوانده نشد" });
      return;
    }
    setManifest(data.rows);
  }

  const byKey = new Map((manifest ?? []).map((r) => [fileKey(r.file), r]));
  const matched = files.filter((f) => byKey.has(fileKey(f.name))).length;

  async function upload() {
    setBusy(true);
    setStatus(null);
    let added = 0;
    const errors: string[] = [];
    try {
      for (let i = 0; i < files.length; i += 5) {
        const batch = files.slice(i, i + 5);
        const form = new FormData();
        const meta = batch.map((f) => {
          const r = byKey.get(fileKey(f.name));
          return { reference: r?.text ?? "", car: r?.car ?? "", tags: [r?.tags, tags].filter(Boolean).join("، ") };
        });
        batch.forEach((f) => form.append("audio", f, f.name));
        form.set("meta", JSON.stringify(meta));
        form.set("source", "upload");
        const res = await fetch("/api/admin/eval/samples", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "بارگذاری نشد");
        added += data.added.length;
        errors.push(...data.errors.map((e: { name: string; error: string }) => `${e.name}: ${e.error}`));
        setStatus({ ok: true, text: `${added} از ${files.length} فایل اضافه شد…` });
      }
      setStatus({ ok: errors.length === 0, text: `${added} نمونه اضافه شد.${errors.length ? ` خطا: ${errors.join("؛ ")}` : ""}` });
      setFiles([]);
      router.refresh();
    } catch (e) {
      setStatus({ ok: false, text: `${added} نمونه اضافه شد؛ بقیه: ${e instanceof Error ? e.message : "خطا"}` });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-sm">
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-1">
          <span className="font-medium">فایل‌های صوتی (WAV، MP3، M4A، OGG…)</span>
          <input type="file" multiple accept="audio/*,.wav,.mp3,.m4a,.ogg,.opus,.amr,.aac,.flac" onChange={(e) => setFiles([...(e.target.files ?? [])])} aria-label="فایل‌های صوتی" />
        </label>
        <label className="space-y-1">
          <span className="font-medium">فهرست (اختیاری، اکسل یا CSV)</span>
          <input type="file" accept=".xlsx,.csv,text/csv" onChange={(e) => e.target.files?.[0] && void loadManifest(e.target.files[0])} aria-label="فهرست نمونه‌ها" />
          <span className="block text-xs text-gray-500">ستون‌ها: فایل، متن، خودرو، برچسب</span>
        </label>
        <label className="space-y-1">
          <span className="font-medium">برچسب برای همه (اختیاری)</span>
          <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="مثلاً تلفن، لهجه‌ی مشهدی، نویز خیابان" />
        </label>
      </div>
      {files.length > 0 && (
        <p className="text-xs text-gray-600">
          {files.length} فایل انتخاب شد
          {manifest ? `؛ ${matched} فایل در فهرست پیدا شد${matched < files.length ? " (بقیه بدون متن درست اضافه می‌شوند)" : ""}` : "؛ بدون فهرست، متن درست را بعداً وارد کنید"}
        </p>
      )}
      <button type="button" className="btn-primary" disabled={busy || !files.length} onClick={() => void upload()}>
        {busy ? "در حال بارگذاری…" : "افزودن نمونه‌ها"}
      </button>
      {status && <p className={status.ok ? "text-emerald-700" : "text-red-600"}>{status.text}</p>}
    </div>
  );
}

/** شروع آزمون روی نمونه‌ها */
export function EvalStart({ engines }: { engines: { id: string; name: string }[] }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<string[]>(engines.map((e) => e.id));
  const [phone, setPhone] = useState(false);
  const [snr, setSnr] = useState("");
  const [tag, setTag] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function start() {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/admin/eval/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, engines: chosen, phone, snr: snr === "" ? null : Number(snr), tag }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "شروع نشد");
      router.push(`/admin/eval/runs/${data.id}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "خطا");
      setBusy(false);
    }
  }

  if (!engines.length) return <p className="text-sm text-gray-500">اول در «سرویس‌های هوش مصنوعی» یک موتور گفتار به متن تعریف کنید.</p>;
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap gap-3">
        {engines.map((e) => (
          <label key={e.id} className="flex items-center gap-1 rounded-lg bg-gray-50 px-2 py-1">
            <input
              type="checkbox"
              checked={chosen.includes(e.id)}
              onChange={(ev) => setChosen((c) => (ev.target.checked ? [...c, e.id] : c.filter((x) => x !== e.id)))}
            />
            {e.name}
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} aria-label="شبیه‌سازی تلفن" />
          شبیه‌سازی خط تلفن (۸ کیلوهرتز)
        </label>
        <label className="flex items-center gap-1">
          نویز:
          <select className="input !w-auto" value={snr} onChange={(e) => setSnr(e.target.value)} aria-label="نویز">
            <option value="">بدون نویز اضافه</option>
            <option value="20">کم (۲۰ دسی‌بل)</option>
            <option value="10">متوسط (۱۰ دسی‌بل)</option>
            <option value="5">زیاد (۵ دسی‌بل)</option>
          </select>
        </label>
        <input className="input !w-48" value={tag} onChange={(e) => setTag(e.target.value)} placeholder="فقط نمونه‌های با برچسب…" aria-label="برچسب" />
        <input className="input !w-48" value={name} onChange={(e) => setName(e.target.value)} placeholder="نام آزمون (اختیاری)" aria-label="نام آزمون" />
      </div>
      <button type="button" className="btn-primary" disabled={busy || !chosen.length} onClick={() => void start()}>
        {busy ? "در حال شروع…" : "شروع آزمون"}
      </button>
      {err && <p className="text-red-600">{err}</p>}
    </div>
  );
}

/** پیشرفت آزمون و دکمه‌های توقف/ادامه/حذف */
export function RunControls({ id, status }: { id: number; status: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (status !== "running") return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [status, router]);
  async function act(action: string) {
    if (action === "delete" && !confirm("این آزمون و نتیجه‌هایش حذف شود؟")) return;
    setBusy(true);
    await fetch(`/api/admin/eval/runs/${id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    setBusy(false);
    if (action === "delete") router.push("/admin/eval");
    else router.refresh();
  }
  return (
    <div className="flex flex-wrap gap-2">
      {status === "running" ? (
        <button className="btn-ghost" disabled={busy} onClick={() => void act("stop")}>توقف</button>
      ) : status !== "done" ? (
        <button className="btn-ghost" disabled={busy} onClick={() => void act("resume")}>ادامه</button>
      ) : null}
      <a className="btn-ghost" href={`/api/admin/eval/runs/${id}/csv`}>دانلود نتیجه (CSV)</a>
      <button className="btn-ghost text-red-600" disabled={busy} onClick={() => void act("delete")}>حذف</button>
    </div>
  );
}

export function DeleteSample({ id }: { id: number }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="text-xs text-red-600"
      onClick={async () => {
        if (!confirm("این نمونه حذف شود؟")) return;
        await fetch(`/api/admin/eval/samples/${id}`, { method: "DELETE" });
        router.refresh();
      }}
    >
      حذف
    </button>
  );
}

type Line = { text: string; car: string | null; spoken: string | null };

/** ضبط نمونه از روی جمله‌های آماده (در مرورگر، با میکروفن) */
export function EvalRecorder({ script, carListId }: { script: Line[]; carListId?: string }) {
  const rec = useWavRecorder();
  const [i, setI] = useState(0);
  const [text, setText] = useState(script[0]?.text ?? "");
  const [car, setCar] = useState(script[0]?.car ?? "");
  const [speaker, setSpeaker] = useState("");
  const [place, setPlace] = useState("ساکت");
  const [clip, setClip] = useState<{ blob: Blob; url: string } | null>(null);
  const [saved, setSaved] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    // برچسب گوینده و محیط از دفعه‌ی قبل (بعد از بارگذاری صفحه)
    const t = setTimeout(() => {
      setSpeaker(localStorage.getItem("eval-speaker") ?? "");
      setPlace(localStorage.getItem("eval-place") ?? "ساکت");
    }, 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => () => void (urlRef.current && URL.revokeObjectURL(urlRef.current)), []);

  function go(n: number) {
    const next = (n + script.length) % script.length;
    setI(next);
    setText(script[next]?.text ?? "");
    setCar(script[next]?.car ?? "");
    setClip(null);
    setMsg(null);
  }

  async function toggle() {
    if (!rec.recording) {
      setClip(null);
      setMsg(null);
      await rec.start();
      return;
    }
    const r = await rec.stop();
    if (!r) return;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = URL.createObjectURL(r.blob);
    setClip({ blob: r.blob, url: urlRef.current });
  }

  async function save() {
    if (!clip) return;
    setBusy(true);
    localStorage.setItem("eval-speaker", speaker);
    localStorage.setItem("eval-place", place);
    const form = new FormData();
    form.append("audio", clip.blob, `rec-${Date.now()}.wav`);
    form.set("meta", JSON.stringify([{ reference: text, car, tags: [speaker, place, "ضبط در پنل"].filter(Boolean).join("، ") }]));
    form.set("source", "recording");
    const res = await fetch("/api/admin/eval/samples", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setMsg({ ok: false, text: data.error ?? "ذخیره نشد" });
      return;
    }
    setSaved((n) => n + 1);
    go(i + 1);
    setMsg({ ok: true, text: "ذخیره شد؛ جمله‌ی بعدی" });
  }

  const line = script[i];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 text-sm md:grid-cols-2">
        <label className="space-y-1">
          <span className="font-medium">گوینده / لهجه (برچسب)</span>
          <input className="input" value={speaker} onChange={(e) => setSpeaker(e.target.value)} placeholder="مثلاً مرد، مشهدی" />
        </label>
        <label className="space-y-1">
          <span className="font-medium">محیط</span>
          <select className="input" value={place} onChange={(e) => setPlace(e.target.value)}>
            {["ساکت", "خیابان", "داخل خودرو", "پشت تلفن (بلندگو)", "شلوغ"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="rounded-2xl bg-brand-50 p-5 text-center">
        <div className="mb-2 text-xs text-gray-500">
          جمله‌ی {i + 1} از {script.length} — {saved} نمونه در این نشست ذخیره شد
        </div>
        <p className="text-xl leading-10 font-bold" data-testid="script-line">{line?.text}</p>
        {line?.spoken && <p className="mt-1 text-xs text-gray-500">«{line.spoken}» را همان‌طور که معمولاً می‌گویید بخوانید</p>}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn-ghost" onClick={() => go(i - 1)} disabled={rec.recording}>قبلی</button>
        <button type="button" className={rec.recording ? "btn-primary !bg-red-600" : "btn-primary"} onClick={() => void toggle()}>
          {rec.recording ? "⏹ پایان ضبط" : clip ? "🎙 ضبط دوباره" : "🎙 ضبط"}
        </button>
        <button type="button" className="btn-ghost" onClick={() => go(i + 1)} disabled={rec.recording}>رد کردن</button>
      </div>
      {rec.recording && (
        <div className="mx-auto h-2 w-48 overflow-hidden rounded bg-gray-200">
          <div className="h-full bg-red-500" style={{ width: `${Math.min(100, rec.level * 100)}%` }} />
        </div>
      )}
      {rec.error && <p className="text-center text-sm text-red-600">{rec.error}</p>}

      {clip && (
        <div className="space-y-3 rounded-xl border border-gray-200 p-4 text-sm">
          <audio controls src={clip.url} className="w-full" />
          <label className="block space-y-1">
            <span className="text-gray-600">متن درست (اگر طور دیگری خواندید، اصلاح کنید)</span>
            <input className="input" value={text} onChange={(e) => setText(e.target.value)} aria-label="متن درست" />
          </label>
          <label className="block space-y-1">
            <span className="text-gray-600">خودرویی که در جمله است</span>
            <input className="input" value={car} onChange={(e) => setCar(e.target.value)} list={carListId} aria-label="خودرو" />
          </label>
          <button type="button" className="btn-primary" disabled={busy || !text.trim()} onClick={() => void save()}>
            {busy ? "در حال ذخیره…" : "ذخیره و جمله‌ی بعدی"}
          </button>
        </div>
      )}
      {msg && <p className={`text-center text-sm ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</p>}
    </div>
  );
}
