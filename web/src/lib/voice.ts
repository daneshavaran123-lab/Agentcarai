// کمک‌تابع‌های صوتی مشترک بین تماس وب و درگاه تلفن

import { noteAiError } from "./ai-errors";
import { aiStatus, getTts } from "./ai-services";
import { textForSpeech } from "./speech-text";
import { recognize, type SttDetail } from "./stt-hybrid";

export async function speak(text: string): Promise<{ audio: { mime: string; base64: string } | null; ms: number }> {
  const tts = await getTts();
  if (!tts || !text) return { audio: null, ms: 0 };
  const t0 = Date.now();
  try {
    // عدد، کد مدل خودرو، شماره و ساعت با حروف، همان‌طور که گفته می‌شود
    const r = await tts.synthesize(textForSpeech(text));
    return { audio: { mime: r.mime, base64: r.audio.toString("base64") }, ms: Date.now() - t0 };
  } catch (e) {
    console.error("TTS failed", e);
    noteAiError("tts", e);
    return { audio: null, ms: Date.now() - t0 };
  }
}

/** گفتار به متن با موتور اصلی و در صورت نیاز موتور دوم (stt-hybrid) */
export async function listen(audio: Buffer, mime: string, filename?: string): Promise<{ text: string; ms: number; detail: SttDetail }> {
  return recognize(audio, mime, filename);
}

export async function voiceStatus() {
  const s = await aiStatus();
  return { stt: s.stt, tts: s.tts };
}
