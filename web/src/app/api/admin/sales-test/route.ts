import { after } from "next/server";
import { adminOr401 } from "@/lib/auth";
import { markStaleSalesRuns, processSalesRun, startSalesRun } from "@/lib/sales-test";

export const dynamic = "force-dynamic";

/** شروع آزمون سناریوهای فروش با سرویس هوش مصنوعی فعلی */
export async function POST() {
  const denied = await adminOr401();
  if (denied) return denied;
  try {
    await markStaleSalesRuns();
    const id = await startSalesRun();
    after(() => processSalesRun(id));
    return Response.json({ ok: true, id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "خطا" }, { status: 400 });
  }
}
