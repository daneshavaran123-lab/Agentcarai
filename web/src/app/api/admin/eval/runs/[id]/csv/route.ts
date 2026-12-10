import { adminOr401 } from "@/lib/auth";
import { runResults } from "@/lib/eval/bench";

export const dynamic = "force-dynamic";

const OUTCOME_FA: Record<string, string> = {
  correct: "درست",
  asked: "پرسیده می‌شود (گزینه‌ی درست هست)",
  asked_wrong: "پرسیده می‌شود (گزینه‌ی درست نیست)",
  wrong: "اشتباه بدون پرسش",
  missed: "نام خودرو شنیده نشد",
};

const cell = (v: unknown) => {
  const s = v == null ? "" : Array.isArray(v) ? v.join(" | ") : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** نتیجه‌ی هر نمونه و هر موتور برای اکسل */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response("not found", { status: 404 });
  const rows = await runResults(Number(id));
  const head = ["نمونه", "موتور", "متن درست", "خودروی درست", "برچسب", "متن موتور", "نتیجه‌ی خودرو", "خودروهای قطعی", "گزینه‌های مبهم", "CER", "WER", "زمان (ms)", "اطمینان", "خطا"];
  const lines = rows.map((r) =>
    [
      r.sample_id, r.engine, r.reference, r.expected_car, r.tags, r.text, r.outcome ? OUTCOME_FA[r.outcome] : "",
      r.cars, r.maybe, r.cer?.toFixed(3), r.wer?.toFixed(3), r.ms, r.confidence?.toFixed(2), r.error,
    ]
      .map(cell)
      .join(","),
  );
  return new Response("﻿" + [head.join(","), ...lines].join("\r\n"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="stt-eval-${id}.csv"` },
  });
}
