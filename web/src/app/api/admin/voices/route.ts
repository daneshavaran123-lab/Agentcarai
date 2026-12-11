import { adminOr401 } from "@/lib/auth";
import { liaraTts, setLiaraVoice, setPiperVoice } from "@/lib/ai-services";
import { PiperTts } from "@/lib/providers/piper";
import type { TtsProvider } from "@/lib/providers/tts";
import { liaraConnection } from "@/lib/providers/http";
import { textForSpeech } from "@/lib/speech-text";
import { explainVoiceError, VOICE_CHECK_TEXT } from "@/lib/voice-candidates";

export const dynamic = "force-dynamic";

const MODEL = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

const NO_LIARA = "اول LIARA_AI_URL و LIARA_AI_KEY را در لیارا بگذارید";

/** موتور صدای درخواست: { engine: "piper" } یا { model, voice } از هوش مصنوعی لیارا */
function pick(b: Record<string, unknown>): TtsProvider | { error: string } {
  if (b.engine === "piper") return new PiperTts();
  if (!liaraConnection()) return { error: NO_LIARA };
  const model = clean(b.model, 100);
  if (!MODEL.test(model)) return { error: "شناسه‌ی مدل نامعتبر است (مثل google/gemini-2.5-flash-tts)" };
  return liaraTts(model, clean(b.voice, 60)) ?? { error: "تنظیم نشده" };
}

/** امتحان یک صدا: { engine: "piper" } یا { model, voice? } و text? ⇒ { audio: { mime, base64 }, ms } */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const tts = pick(b);
  if ("error" in tts) return Response.json({ error: tts.error }, { status: 400 });
  const text = clean(b.text, 400) || VOICE_CHECK_TEXT;
  const t0 = Date.now();
  try {
    const r = await tts.synthesize(textForSpeech(text));
    return Response.json({ audio: { mime: r.mime, base64: r.audio.toString("base64") }, ms: Date.now() - t0 });
  } catch (e) {
    return Response.json({ error: explainVoiceError(e instanceof Error ? e.message : "خطا"), ms: Date.now() - t0 }, { status: 502 });
  }
}

/** انتخاب صدای تماس‌ها: { engine: "piper" } یا { model, voice } یا { off: true } */
export async function PUT(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.off === true) {
    const s = await setLiaraVoice(null);
    return Response.json({ tts: s.tts, liaraTts: s.liaraTts ?? null });
  }
  const tts = pick(b);
  if ("error" in tts) return Response.json({ error: tts.error }, { status: 400 });
  // صدایی که کار نمی‌کند ذخیره نمی‌شود: یک جمله‌ی کوتاه امتحان می‌شود
  try {
    const r = await tts.synthesize(textForSpeech(VOICE_CHECK_TEXT));
    if (!r.audio.length) throw new Error("صدایی برنگشت");
  } catch (e) {
    const why = e instanceof Error ? e.message : "خطا";
    return Response.json({ error: `این صدا کار نکرد و ذخیره نشد: ${explainVoiceError(why)}` }, { status: 502 });
  }
  const s = b.engine === "piper" ? await setPiperVoice() : await setLiaraVoice({ model: clean(b.model, 100), voice: clean(b.voice, 60) });
  return Response.json({ tts: s.tts, liaraTts: s.liaraTts ?? null });
}
