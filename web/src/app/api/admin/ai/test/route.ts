import { adminOr401 } from "@/lib/auth";
import { engineById, type ServiceKind } from "@/lib/ai-services";
import { sttVocabulary } from "@/lib/cars/names";
import type { LlmProvider } from "@/lib/providers/llm";
import type { SttProvider } from "@/lib/providers/stt";
import type { TtsProvider } from "@/lib/providers/tts";
import { textForSpeech } from "@/lib/speech-text";

export const dynamic = "force-dynamic";

/**
 * آزمایش یک سرویس ذخیره‌شده.
 * multipart: kind=stt ، id ، audio | JSON: { kind: "llm" | "tts", id, text? }
 */
export async function POST(req: Request) {
  const denied = await adminOr401();
  if (denied) return denied;
  let kind = "";
  let id = "";
  let text = "";
  let audio: File | null = null;
  if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const f = await req.formData();
    kind = String(f.get("kind") ?? "");
    id = String(f.get("id") ?? "");
    const a = f.get("audio");
    if (a instanceof File && a.size) audio = a;
  } else {
    const b = (await req.json().catch(() => ({}))) as { kind?: string; id?: string; text?: string };
    kind = b.kind ?? "";
    id = b.id ?? "";
    text = (b.text ?? "").slice(0, 500);
  }
  if (!["stt", "llm", "tts"].includes(kind)) return Response.json({ error: "نوع نامعتبر" }, { status: 400 });
  const eng = await engineById(kind as ServiceKind, id);
  if (!eng) return Response.json({ error: "این سرویس پیدا نشد یا تنظیم نشده است؛ اول ذخیره کنید" }, { status: 404 });

  const t0 = Date.now();
  try {
    if (kind === "stt") {
      if (!audio) return Response.json({ error: "فایل صوتی لازم است" }, { status: 400 });
      if (audio.size > 10 * 1024 * 1024) return Response.json({ error: "فایل بزرگ است" }, { status: 413 });
      const { names, prompt } = await sttVocabulary();
      const r = await (eng as SttProvider).transcribe(Buffer.from(await audio.arrayBuffer()), audio.type || "audio/wav", audio.name || "test.wav", {
        vocab: names,
        prompt,
      });
      return Response.json({ ok: true, text: r.text, confidence: r.confidence ?? null, ms: Date.now() - t0 });
    }
    if (kind === "llm") {
      const r = await (eng as LlmProvider).chat({
        messages: [
          { role: "system", content: "تو دستیار فروش یک نمایشگاه خودرو هستی. خیلی کوتاه و فارسی جواب بده." },
          { role: "user", content: text || "سلام، در یک جمله بگو چه کمکی از تو برمی‌آید؟" },
        ],
        maxTokens: 200,
      });
      return Response.json({ ok: true, text: r.content, ms: Date.now() - t0 });
    }
    const r = await (eng as TtsProvider).synthesize(
      textForSpeech(text || "سلام، وقتتون بخیر. ام وی ام X55 مدل ۱۴۰۴ داریم، قیمتش یک میلیارد و هشتصد میلیون تومنه. برای فردا ساعت ۱۷:۳۰ وقت بذارم؟"),
    );
    return Response.json({ ok: true, audio: { mime: r.mime, base64: r.audio.toString("base64") }, ms: Date.now() - t0 });
  } catch (e) {
    return Response.json({ ok: false, error: e instanceof Error ? e.message.slice(0, 400) : "خطا", ms: Date.now() - t0 });
  }
}
