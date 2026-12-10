"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type Result = {
  total: number;
  inserted: number;
  updated: number;
  failed: number;
  deactivated: number;
  matchedRequests: number;
  errors: { row: number; message: string }[];
  warnings: { row: number; message: string }[];
  specs: { total: number; saved: number; errors: { row: number; message: string }[] } | null;
  error?: string;
};

const fa = (n: number) => n.toLocaleString("fa-IR");

export function InventoryUpload() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/admin/inventory/import", { method: "POST", body: new FormData(e.currentTarget) });
      const data = (await res.json()) as Result;
      if (!res.ok) setError(data.error ?? "خطا");
      else {
        setResult(data);
        router.refresh();
      }
    } catch {
      setError("ارسال فایل ناموفق بود");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={onSubmit} className="flex flex-wrap items-center gap-3">
        <input
          name="file"
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          required
          className="block text-sm file:ml-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-brand-700"
        />
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" name="fullSync" defaultChecked />
          همگام‌سازی کامل (خودروهایی که در فایل نیستند مخفی شوند)
        </label>
        <button className="btn-primary" disabled={busy}>{busy ? "در حال بارگذاری…" : "بارگذاری اکسل"}</button>
      </form>
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {result && (
        <div className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">
          {(result.total > 0 || !result.specs) && (
            <p className="font-medium">
              {fa(result.total)} ردیف خوانده شد: {fa(result.inserted)} خودروی جدید، {fa(result.updated)} به‌روزرسانی
              {result.deactivated ? `، ${fa(result.deactivated)} خودرو مخفی شد` : ""}
              {result.failed ? `، ${fa(result.failed)} ردیف خطا` : ""}.
            </p>
          )}
          {result.specs && (
            <p className="mt-1">
              📋 مشخصات مدل‌ها: {fa(result.specs.saved)} مدل ذخیره شد
              {result.specs.errors.length ? `، ${fa(result.specs.errors.length)} ردیف خطا (${result.specs.errors.slice(0, 3).map((e) => `ردیف ${fa(e.row)}: ${e.message}`).join("؛ ")})` : ""}.
            </p>
          )}
          {result.matchedRequests > 0 && (
            <p className="mt-1">🎯 برای {fa(result.matchedRequests)} درخواست خرید، خودروی مناسب پیدا شد (صفحه‌ی درخواست‌های خرید).</p>
          )}
          {[...result.errors, ...result.warnings].length > 0 && (
            <ul className="mt-2 list-inside list-disc text-xs text-amber-800">
              {[...result.errors, ...result.warnings].slice(0, 30).map((e, i) => (
                <li key={i}>ردیف {fa(e.row)}: {e.message}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
