"use client";

import { useActionState } from "react";
import { saveSalesTests } from "@/app/admin/actions";

/** ویرایش متن سناریوهای آزمون فروش */
export function SalesTestEditor({ text }: { text: string }) {
  const [state, action, pending] = useActionState(saveSalesTests, { message: "" });
  return (
    <form action={action} className="space-y-3">
      <textarea name="text" defaultValue={text} rows={18} dir="rtl" className="input font-sans text-sm leading-7" />
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn-primary" disabled={pending}>{pending ? "در حال ذخیره…" : "ذخیره‌ی سناریوها"}</button>
        {state.message && <span className="text-sm text-gray-600">{state.message}</span>}
      </div>
    </form>
  );
}
