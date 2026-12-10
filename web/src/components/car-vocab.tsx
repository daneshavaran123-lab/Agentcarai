"use client";

import { startTransition, useActionState, useState } from "react";
import { saveCarVocab } from "@/app/admin/actions";

type TestResult = {
  text: string;
  changed: boolean;
  matches: { heard: string; text: string; names: string[]; source: string; inStock: boolean; changed: boolean }[];
  notes: string[];
};

const SOURCE: Record<string, string> = { custom: "نام‌های نمایشگاه", inventory: "در موجودی", catalog: "فهرست بازار" };

const EXAMPLES = ["یه دویست و شیش تیپ پنج دارین؟", "جک اس فایو اتوماتیک", "طیبا دارین", "آی ایکس سی و پنج", "تیگو سون پرو"];

/** آزمایش: متنی که سرویس تبدیل گفتار نوشته را بدهید و ببینید دستیار چه می‌فهمد */
export function CarNameTester() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(value: string) {
    if (!value.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/vocab/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "خطا");
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "خطا");
      setResult(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          run(text);
        }}
      >
        <input
          className="input flex-1"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="مثلاً: یه دویست و شیش تیپ پنج دارین؟"
          aria-label="متن شنیده‌شده"
        />
        <button className="btn-primary" disabled={busy || !text.trim()}>
          {busy ? "…" : "آزمایش"}
        </button>
      </form>
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((ex) => (
          <button
            key={ex}
            type="button"
            className="rounded-full bg-gray-100 px-3 py-1 text-xs text-gray-700 hover:bg-gray-200"
            onClick={() => {
              setText(ex);
              run(ex);
            }}
          >
            {ex}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {result && (
        <div className="space-y-2 rounded-xl bg-gray-50 p-3 text-sm" data-testid="vocab-result">
          <p>
            <span className="text-gray-500">دستیار می‌فهمد: </span>
            <b data-testid="vocab-understood">{result.text}</b>
            {!result.changed && <span className="mr-2 text-xs text-gray-500">(بدون تغییر)</span>}
          </p>
          {result.matches.length > 0 && (
            <ul className="space-y-1">
              {result.matches.map((m, i) => (
                <li key={i} className="text-xs text-gray-700">
                  «{m.heard}» ← {m.names.join(" یا ")}
                  <span className="mr-2 rounded bg-white px-1.5 py-0.5 text-gray-500">
                    {SOURCE[m.source] ?? m.source}
                    {m.inStock && m.source !== "inventory" ? "، در موجودی" : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {result.notes.length > 0 && (
            <div className="text-xs text-amber-800">
              یادداشت برای دستیار:
              <ul className="list-inside list-disc">
                {result.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CarVocabForm({ text }: { text: string }) {
  const [state, action, pending] = useActionState(saveCarVocab, { message: "" });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => action(data));
      }}
      className="space-y-3"
    >
      <textarea
        name="vocab"
        defaultValue={text}
        rows={10}
        className="input font-mono text-sm leading-7"
        placeholder={"هیوندای توسان = توسن، آی ایکس سی و پنج\nدنا پلاس = دناپلاس، دنا +\nکی‌ام‌سی T8 = تی هشت"}
        aria-label="نام‌های دیگر خودروها"
      />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>
          {pending ? "در حال ذخیره…" : "ذخیره‌ی نام‌ها"}
        </button>
        {state.message && <span className="text-sm text-emerald-700">{state.message}</span>}
      </div>
    </form>
  );
}
