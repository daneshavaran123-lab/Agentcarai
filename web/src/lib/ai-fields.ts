// فیلدهای فرم هر نوع سرویس در پنل «سرویس‌های هوش مصنوعی» (بدون وابستگی به سرور)

export type FieldDef = { key: string; label: string; placeholder?: string; long?: boolean };

const AUTH: FieldDef[] = [
  { key: "AUTH_HEADER", label: "نام هدر کلید", placeholder: "Authorization" },
  { key: "AUTH_PREFIX", label: "پیشوند کلید (- یعنی بدون پیشوند)", placeholder: "Bearer" },
];

export const ENGINE_FIELDS: Record<string, FieldDef[]> = {
  "stt:http": [
    { key: "URL", label: "نشانی سرویس", placeholder: "https://…/speech-to-text" },
    { key: "FILE_FIELD", label: "نام فیلد فایل صوتی", placeholder: "file" },
    { key: "EXTRA_FIELDS", label: "فیلدهای اضافه (JSON)؛ {{vocab}} = نام خودروها", placeholder: '{"language":"fa","hotwords":"{{vocab}}"}', long: true },
    { key: "RESPONSE_PATH", label: "مسیر متن در پاسخ JSON", placeholder: "text" },
    { key: "CONFIDENCE_PATH", label: "مسیر میزان اطمینان (اختیاری)", placeholder: "confidence" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "20000" },
  ],
  "stt:openai": [
    { key: "BASE_URL", label: "نشانی پایه (تا /v1)", placeholder: "http://stt-server:8000/v1" },
    { key: "MODEL", label: "مدل", placeholder: "whisper-1" },
    { key: "PROMPT", label: "متن راهنما: auto (نام خودروها) | off | متن دلخواه", placeholder: "auto" },
    { key: "RESPONSE_FORMAT", label: "verbose_json برای گرفتن میزان اطمینان", placeholder: "" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "20000" },
  ],
  "stt:chat": [
    { key: "BASE_URL", label: "نشانی پایه (تا /v1)", placeholder: "https://ai.liara.ir/api/<شناسه>/v1" },
    { key: "MODEL", label: "مدلی که صدا می‌شنود", placeholder: "google/gemini-3-flash-preview" },
    { key: "PROMPT", label: "متن راهنما: auto (نام خودروها) | off | متن دلخواه", placeholder: "auto" },
    { key: "MAX_TOKENS", label: "حداکثر توکن پاسخ", placeholder: "2000" },
    { key: "REASONING_EFFORT", label: "میزان فکر (اختیاری): low برای سرعت بیشتر", placeholder: "" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "20000" },
  ],
  "llm:openai": [
    { key: "BASE_URL", label: "نشانی پایه (تا /v1)", placeholder: "https://…/v1" },
    { key: "MODEL", label: "مدل", placeholder: "" },
    { key: "TOOL_MODE", label: "روش ابزارها: json یا native", placeholder: "json" },
    { key: "TEMPERATURE", label: "دما", placeholder: "0.3" },
    { key: "MAX_TOKENS", label: "حداکثر توکن پاسخ (برای مدل‌های فکرکننده بیشتر، مثلاً 4000)", placeholder: "700" },
    { key: "REASONING_EFFORT", label: "میزان فکر (اختیاری): low برای سرعت بیشتر", placeholder: "" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "30000" },
  ],
  "llm:mock": [],
  "tts:http": [
    { key: "URL", label: "نشانی سرویس", placeholder: "https://…/text-to-speech" },
    { key: "BODY_TEMPLATE", label: "بدنه‌ی درخواست (JSON)؛ {{text}} = متن", placeholder: '{"text":"{{text}}","speaker":"female"}', long: true },
    { key: "RESPONSE_TYPE", label: "نوع پاسخ: audio | json-url | json-base64", placeholder: "audio" },
    { key: "RESPONSE_PATH", label: "مسیر لینک یا base64 در JSON", placeholder: "url" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "20000" },
  ],
  "tts:openai": [
    { key: "BASE_URL", label: "نشانی پایه (تا /v1)", placeholder: "http://piper:8000/v1" },
    { key: "MODEL", label: "مدل", placeholder: "tts-1" },
    { key: "VOICE", label: "صدا", placeholder: "" },
    ...AUTH,
    { key: "TIMEOUT_MS", label: "مهلت (میلی‌ثانیه)", placeholder: "20000" },
  ],
};

export const PROVIDER_LABEL: Record<string, string> = {
  "stt:http": "سرویس HTTP (فایل صوتی با multipart)",
  "stt:openai": "سازگار با OpenAI (‎/audio/transcriptions‎)",
  "stt:chat": "مدل چتی که صدا می‌شنود (‎/chat/completions‎، مثل Gemini)",
  "llm:openai": "سازگار با OpenAI (‎/chat/completions‎)",
  "llm:mock": "حالت نمایشی",
  "tts:http": "سرویس HTTP",
  "tts:openai": "سازگار با OpenAI (‎/audio/speech‎)",
};

export const KIND_LABEL = { stt: "گفتار به متن", llm: "مدل زبانی", tts: "متن به گفتار" } as const;
