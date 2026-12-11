"use client";

import Link from "next/link";

/** خطای صفحه‌های پنل (معمولاً وصل نبودن پایگاه داده): راه رسیدن به «وضعیت سرور» */
export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card max-w-xl space-y-3 text-sm leading-7">
      <h1 className="text-lg font-bold">این صفحه باز نشد</h1>
      <p>بیشتر وقت‌ها یعنی برنامه به پایگاه داده وصل نیست. علت دقیق و راه رفعش در «وضعیت سرور» آمده است.</p>
      <div className="flex gap-2">
        <Link href="/admin/status" className="btn-primary">
          وضعیت سرور
        </Link>
        <button type="button" className="btn-ghost" onClick={reset}>
          دوباره امتحان کن
        </button>
      </div>
    </div>
  );
}
