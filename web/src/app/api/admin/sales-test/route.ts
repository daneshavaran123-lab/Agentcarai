import { after } from "next/server";
import { adminOr401 } from "@/lib/auth";
import { markStaleSalesRuns, processSalesBatch, startSalesBatch } from "@/lib/sales-test";

export const dynamic = "force-dynamic";

/** شروع آزمون سناریوهای فروش با سرویس هوش مصنوعی فعلی؛ {"runs": 3} برای داوری معیار پذیرش */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as { runs?: number };
    await markStaleSalesRuns();
    const ids = await startSalesBatch(Number(body.runs) || 1);
    after(() => processSalesBatch(ids));
    return Response.json({ ok: true, id: ids[0], ids });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "خطا" }, { status: 400 });
  }
}
