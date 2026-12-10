"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** دکمه‌ی شروع آزمون؛ تا وقتی آزمون در جریان است، صفحه هر چند ثانیه تازه می‌شود */
export function SalesTestRunner({ running }: { running: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(t);
  }, [running, router]);

  async function start(runs: number) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/sales-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runs }),
      });
      const data = (await res.json()) as { id?: number; error?: string };
      if (!res.ok || !data.id) setError(data.error ?? "خطا");
      else router.push(`/admin/sales-test?run=${data.id}`);
    } catch {
      setError("اتصال برقرار نشد");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button className="btn-primary" onClick={() => start(1)} disabled={busy || running} data-testid="sales-test-start">
        {running ? "آزمون در حال اجراست…" : busy ? "در حال شروع…" : "▶ اجرای آزمون"}
      </button>
      <button
        className="btn-ghost"
        onClick={() => start(3)}
        disabled={busy || running}
        data-testid="sales-test-accept"
        title="سه بار پشت سر هم با همان سرویس، و داوری معیار پذیرش"
      >
        اجرای سه‌باره (معیار پذیرش)
      </button>
      {error && <span className="text-sm text-red-700">{error}</span>}
    </div>
  );
}
