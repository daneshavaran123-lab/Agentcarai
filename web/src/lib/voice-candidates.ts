// مدل‌های صدای هوش مصنوعی لیارا برای صفحه‌ی «امتحان صدا» (بدون وابستگی به سرور)
//
// قیمت‌ها از فهرست مدل‌های پنل لیارا (آذر ۱۴۰۵) برداشته شده‌اند. هزینه‌ی هر گفت‌وگو تخمینی است:
// حدود ۱۲۰۰ نویسه پاسخ گفتاری در یک گفت‌وگو، کارمزد ۲۵٪ و دلار ۲۹۶٬۲۴۴ تومان.
// مدل‌هایی که پیداست فارسی ندارند (مثل Deepgram Aura و Sesame) در فهرست نیستند؛ با «مدل دیگر» می‌شود امتحانشان کرد.

export type VoiceCandidate = {
  model: string;
  label: string;
  /** صدای پیش‌فرض؛ خالی = صدای پیش‌فرض خود سرویس */
  voice: string;
  /** تخمین هزینه‌ی صدای یک گفت‌وگو به هزار تومان */
  costK: number;
  /** یادداشت کوتاه کنار مدل */
  note?: string;
};

export const VOICE_CANDIDATES: VoiceCandidate[] = [
  { model: "google/gemini-3.1-flash-tts-preview", label: "Gemini 3.1 Flash TTS", voice: "Kore", costK: 17, note: "پیشنهادی: فارسی را می‌شناسد" },
  { model: "google/gemini-2.5-flash-tts", label: "Gemini 2.5 Flash TTS", voice: "Kore", costK: 8, note: "ارزان‌تر، ولی در بعضی پلن‌های لیارا باز نیست" },
  { model: "google/gemini-2.5-pro-tts", label: "Gemini 2.5 Pro TTS", voice: "Kore", costK: 17 },
  { model: "elevenlabs/eleven-v3", label: "ElevenLabs v3", voice: "", costK: 36 },
  { model: "elevenlabs/eleven-v4", label: "ElevenLabs v4", voice: "", costK: 36 },
  { model: "elevenlabs/eleven-v4-turbo", label: "ElevenLabs v4 Turbo", voice: "", costK: 18 },
  { model: "minimax/speech-2.8-turbo", label: "MiniMax Speech 2.8 Turbo", voice: "", costK: 27 },
  { model: "microsoft/mai-voice-2-flash", label: "Microsoft MAI-Voice-2 Flash", voice: "", costK: 7 },
  { model: "fish-audio/s2-pro", label: "Fish Audio S2 Pro", voice: "", costK: 7 },
  { model: "x-ai/grok-voice-tts-1.0", label: "Grok Voice TTS", voice: "", costK: 7 },
  { model: "mistralai/voxtral-mini-tts-3-0", label: "Mistral Voxtral TTS 3", voice: "", costK: 6 },
  { model: "qwen/qwen-audio-3.1-tts-flash", label: "Qwen Audio 3.1 TTS Flash", voice: "Cherry", costK: 1, note: "ارزان، ولی صداهای Qwen معمولاً فارسی بلد نیستند" },
];

/** توضیح ساده‌ی خطای سرویس صدا، پیش از متن اصلی خطا */
export function explainVoiceError(message: string): string {
  const why = /plan|upgrade|model_not_supported/i.test(message)
    ? "پلن فعلی هوش مصنوعی لیارا این مدل را ندارد."
    : /\b401\b|unauthori[sz]ed|invalid[^"]*key/i.test(message)
      ? "کلید لیارا پذیرفته نشد."
      : /voice/i.test(message) && /invalid|unknown|not (found|supported)|required/i.test(message)
        ? "نام صدا را نپذیرفت؛ خانه‌ی «صدا» را خالی کنید یا نام دیگری بنویسید."
        : /response_format|audio format/i.test(message)
          ? "این مدل قالب صدا را نپذیرفت."
          : /timeout|aborted/i.test(message)
            ? "سرویس صدا دیر جواب داد."
            : "";
  return why ? `${why} (${message})` : message;
}

/** جمله‌ی کوتاهی که پیش از ذخیره‌ی صدا با آن امتحان می‌شود */
export const VOICE_CHECK_TEXT = "سلام، در خدمتم.";

export const VOICE_SAMPLE_TEXT =
  "سلام، به نمایشگاه خودرو داوودی خوش اومدید. الان یه تارای سفید مدل ۱۴۰۳ داریم، قیمتش هشتصد و پنجاه میلیون تومنه. برای چه کاری ماشین می‌خواید؟";
