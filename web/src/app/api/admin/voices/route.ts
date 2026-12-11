import { adminOr401 } from "@/lib/auth";
import { liaraTts, setLiaraVoice } from "@/lib/ai-services";
import { liaraConnection } from "@/lib/providers/http";
import { textForSpeech } from "@/lib/speech-text";
import { explainVoiceError, VOICE_CHECK_TEXT } from "@/lib/voice-candidates";

export const dynamic = "force-dynamic";

const MODEL = /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i;
const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** امتحان یک مدل صدای لیارا: { model, voice?, text? } ⇒ { audio: { mime, base64 }, ms } */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  if (!liaraConnection()) return Response.json({ error: "اول LIARA_AI_URL و LIARA_AI_KEY را در لیارا بگذارید" }, { status: 400 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const model = clean(b.model, 100);
  if (!MODEL.test(model)) return Response.json({ error: "شناسه‌ی مدل نامعتبر است (مثل google/gemini-2.5-flash-tts)" }, { status: 400 });
  const text = clean(b.text, 400) || VOICE_CHECK_TEXT;
  const tts = liaraTts(model, clean(b.voice, 60));
  if (!tts) return Response.json({ error: "تنظیم نشده" }, { status: 400 });
  const t0 = Date.now();
  try {
    const r = await tts.synthesize(textForSpeech(text));
    return Response.json({ audio: { mime: r.mime, base64: r.audio.toString("base64") }, ms: Date.now() - t0 });
  } catch (e) {
    return Response.json({ error: explainVoiceError(e instanceof Error ? e.message : "خطا"), ms: Date.now() - t0 }, { status: 502 });
  }
}

/** انتخاب صدای تماس‌ها: { model, voice } یا { off: true } */
export async function PUT(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.off === true) {
    const s = await setLiaraVoice(null);
    return Response.json({ tts: s.tts, liaraTts: s.liaraTts ?? null });
  }
  const model = clean(b.model, 100);
  if (!MODEL.test(model)) return Response.json({ error: "شناسه‌ی مدل نامعتبر است" }, { status: 400 });
  if (!liaraConnection()) return Response.json({ error: "اول LIARA_AI_URL و LIARA_AI_KEY را در لیارا بگذارید" }, { status: 400 });
  const voice = clean(b.voice, 60);
  // صدایی که کار نمی‌کند ذخیره نمی‌شود: یک جمله‌ی کوتاه امتحان می‌شود
  try {
    const r = await liaraTts(model, voice)?.synthesize(textForSpeech(VOICE_CHECK_TEXT));
    if (!r?.audio.length) throw new Error("صدایی برنگشت");
  } catch (e) {
    const why = e instanceof Error ? e.message : "خطا";
    return Response.json({ error: `این صدا کار نکرد و ذخیره نشد: ${explainVoiceError(why)}` }, { status: 502 });
  }
  const s = await setLiaraVoice({ model, voice });
  return Response.json({ tts: s.tts, liaraTts: s.liaraTts ?? null });
}
