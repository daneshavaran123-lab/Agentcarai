import { getTts } from "@/lib/ai-services";
import { ttsKeyMatches } from "@/lib/live-avatar/engine";
import { ENGINE_PCM_RATE, PcmCache, toEnginePcm } from "@/lib/live-avatar/pcm";
import { clientIp, rateLimitHourly } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { enginePcmCache?: PcmCache };
const cache = (g.enginePcmCache ??= new PcmCache());

function pcmResponse(pcm: Buffer, ms: number, cached: boolean) {
  return new Response(new Uint8Array(pcm), {
    headers: {
      "Content-Type": `audio/pcm;rate=${ENGINE_PCM_RATE};encoding=signed-int;bits=16;channels=1`,
      "Content-Length": String(pcm.length),
      "Cache-Control": "no-store",
      "X-TTS-Ms": String(ms),
      "X-TTS-Cache": cached ? "hit" : "miss",
    },
  });
}

/**
 * صدای فارسی برای موتور آواتار زنده، با همان سرویس متن به گفتاری که در پنل انتخاب شده.
 * در Mynah: tts.base_url = https://<دامنه‌ی برنامه>/api/avatar-engine/<AVATAR_ENGINE_TTS_KEY>
 * Mynah بدون هدر رمز درخواست می‌دهد، پس رمز در خود نشانی است.
 * پاسخ: PCM خام int16، تک‌کاناله، ۲۴ کیلوهرتز (همان چیزی که Mynah با response_format=pcm می‌خواهد).
 */
export async function POST(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!ttsKeyMatches(key)) return new Response("not found", { status: 404 });
  if (!rateLimitHourly(`avatar-tts:${clientIp(req)}`, "RATE_LIMIT_AVATAR_TTS_PER_HOUR", 2000)) {
    return Response.json({ error: "too many requests" }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { input?: unknown };
  const input = typeof body.input === "string" ? body.input.trim() : "";
  if (!input || input.length > 3000) return Response.json({ error: "input is required (max 3000 chars)" }, { status: 400 });

  const tts = await getTts();
  if (!tts) return Response.json({ error: "no TTS service is configured in the panel" }, { status: 503 });
  const t0 = Date.now();
  const cacheKey = cache.key(tts.id, input);
  const hit = cache.get(cacheKey);
  if (hit) return pcmResponse(hit, Date.now() - t0, true);
  try {
    // متن را برنامه پیش از فرستادن برای موتور آماده‌ی گفتن کرده (textForSpeech)
    const r = await tts.synthesize(input);
    const pcm = await toEnginePcm(r.audio);
    if (!pcm) {
      console.error(`live avatar TTS: unsupported audio ${r.mime}`);
      return Response.json({ error: `unsupported TTS audio format ${r.mime}` }, { status: 502 });
    }
    cache.put(cacheKey, pcm);
    return pcmResponse(pcm, Date.now() - t0, false);
  } catch (e) {
    console.error("live avatar TTS failed", e);
    return Response.json({ error: "TTS failed" }, { status: 502 });
  }
}
