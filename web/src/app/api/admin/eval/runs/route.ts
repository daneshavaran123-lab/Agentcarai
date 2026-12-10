import { after } from "next/server";
import { adminOr401 } from "@/lib/auth";
import { processRun, startRun } from "@/lib/eval/bench";

export const dynamic = "force-dynamic";

/** شروع آزمون: { name, engines: ["env","stt-1","hybrid"], phone, snr, tag } */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { name?: string; engines?: string[]; phone?: boolean; snr?: number | null; tag?: string };
  try {
    const id = await startRun(b.name ?? "", Array.isArray(b.engines) ? b.engines.map(String) : [], {
      phone: b.phone === true,
      snr: b.snr ?? null,
      tag: b.tag ?? null,
    });
    after(() => processRun(id));
    return Response.json({ ok: true, id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "خطا" }, { status: 400 });
  }
}
