// کمک‌تابع‌های صوتی مشترک بین تماس وب و درگاه تلفن

import { sttVocabulary } from "./cars/names";
import { getStt } from "./providers/stt";
import { getTts } from "./providers/tts";

export async function speak(text: string): Promise<{ audio: { mime: string; base64: string } | null; ms: number }> {
  const tts = getTts();
  if (!tts || !text) return { audio: null, ms: 0 };
  const t0 = Date.now();
  try {
    const r = await tts.synthesize(text);
    return { audio: { mime: r.mime, base64: r.audio.toString("base64") }, ms: Date.now() - t0 };
  } catch (e) {
    console.error("TTS failed", e);
    return { audio: null, ms: Date.now() - t0 };
  }
}

export async function listen(audio: Buffer, mime: string, filename?: string): Promise<{ text: string; ms: number }> {
  const stt = getStt();
  if (!stt) throw new Error("سرویس تبدیل گفتار به متن تنظیم نشده است");
  const t0 = Date.now();
  const { names, prompt } = await sttVocabulary();
  const text = await stt.transcribe(audio, mime, filename, { vocab: names, prompt });
  return { text, ms: Date.now() - t0 };
}

export function voiceStatus() {
  return {
    stt: getStt()?.name ?? null,
    tts: getTts()?.name ?? null,
  };
}
