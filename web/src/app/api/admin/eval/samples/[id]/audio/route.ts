import { adminOr401 } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { phoneSimulate } from "@/lib/eval/audio";

export const dynamic = "force-dynamic";

/** صدای نمونه؛ با ?phone=1&snr=10 همان صدا با شبیه‌سازی خط تلفن و نویز (برای شنیدن پیش از آزمون) */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await adminOr401();
  if (denied) return denied;
  const { id } = await params;
  if (!/^\d+$/.test(id)) return new Response("not found", { status: 404 });
  const row = await q1<{ id: number; mime: string; audio: Buffer }>("SELECT id, mime, audio FROM eval_samples WHERE id = $1", [id]);
  if (!row) return new Response("not found", { status: 404 });
  const url = new URL(req.url);
  const phone = url.searchParams.get("phone") === "1";
  const snrRaw = url.searchParams.get("snr");
  const snr = snrRaw && Number.isFinite(Number(snrRaw)) ? Number(snrRaw) : null;
  let data = row.audio;
  let mime = row.mime;
  if (phone || snr != null) {
    const sim = phoneSimulate(row.audio, { phone, snr, seed: row.id });
    if (sim) {
      data = sim;
      mime = "audio/wav";
    }
  }
  return new Response(new Uint8Array(data), { headers: { "Content-Type": mime, "Cache-Control": "private, max-age=600" } });
}
