# اتصال سرویس‌های هوش مصنوعی

منشی سه سرویس جدا دارد که هر کدام با متغیرهای محیطی (`.env`) تنظیم می‌شود و بدون تغییر کد قابل تعویض است:

```
صدای مشتری ──▶ گفتار به متن (STT) ──▶ مدل زبانی (LLM) + ابزارها ──▶ متن به گفتار (TTS) ──▶ صدای منشی
```

بعد از هر تغییر، برنامه را دوباره راه بیندازید (`docker compose up -d`) و در پنل ← **تنظیمات** وضعیت سرویس‌ها را ببینید. بعد از صفحه‌ی `/call` یک تماس آزمایشی بگیرید؛ در پنل ← **تماس‌ها** زمان هر مرحله (شنیدن، فکر کردن، صحبت) برای هر نوبت ثبت می‌شود.

> هدف: کل یک نوبت (شنیدن تا شروع پخش جواب) زیر ۲ تا ۳ ثانیه. سرویس‌هایی را انتخاب کنید که سرورشان نزدیک سرور شماست.

---

## ۱. مدل زبانی (`LLM_*`)

هر سرویسی که API سازگار با OpenAI (`POST {LLM_BASE_URL}/chat/completions`) دارد کار می‌کند.

| متغیر | توضیح |
|---|---|
| `LLM_PROVIDER` | `openai` برای سرویس واقعی، `mock` برای حالت نمایشی |
| `LLM_BASE_URL` | آدرس پایه، معمولاً به `/v1` ختم می‌شود |
| `LLM_API_KEY` | کلید (اگر لازم است) |
| `LLM_AUTH_HEADER` / `LLM_AUTH_PREFIX` | پیش‌فرض `Authorization: Bearer <کلید>`؛ برای هدری مثل `x-api-key` بدون پیشوند: `LLM_AUTH_HEADER=x-api-key` و `LLM_AUTH_PREFIX=` |
| `LLM_MODEL` | نام مدل |
| `LLM_TOOL_MODE` | `json` (پیش‌فرض): منشی خروجی را به شکل JSON می‌خواهد و با هر مدلی کار می‌کند · `native`: function calling استاندارد، فقط اگر مدل/سرویس آن را درست پشتیبانی می‌کند |

### گزینه‌ی الف: سرویس ابری ایرانی

اگر سرویس، API سازگار با OpenAI دارد، فقط آدرس و کلید و نام مدل را از مستندات آن بردارید:

```env
LLM_PROVIDER=openai
LLM_BASE_URL=https://<آدرس API سرویس>/v1
LLM_API_KEY=<کلید>
LLM_MODEL=<نام مدل از پنل سرویس>
LLM_TOOL_MODE=json
```

### گزینه‌ی ب: مدل متن‌باز روی سرور خودتان

vLLM، Ollama و llama.cpp همه API سازگار با OpenAI دارند. مدل‌های متن‌باز با فارسی قابل قبول (مثلاً خانواده‌ی Qwen یا Gemma یا مدل درنا از پارت) را امتحان کنید؛ برای یک مدل حدود ۷ تا ۱۴ میلیارد پارامتری یک کارت گرافیک با ۱۶ تا ۲۴ گیگ حافظه مناسب است.

```env
# vLLM
LLM_PROVIDER=openai
LLM_BASE_URL=http://<سرور GPU>:8000/v1
LLM_MODEL=<نام مدلی که vLLM بالا آورده>

# Ollama
LLM_PROVIDER=openai
LLM_BASE_URL=http://<سرور>:11434/v1
LLM_MODEL=<نام مدل در Ollama>
```

**چطور مدل را بسنجید:** چند تماس آزمایشی با سناریوهای واقعی بگیرید (بودجه، رزرو وقت، شماره) و در پنل جزئیات ابزارها را ببینید. مدل خوب: ابزار درست را با آرگومان درست صدا می‌زند، قیمتی از خودش نمی‌سازد و جواب‌هایش کوتاه و محاوره‌ای است. اگر مدل در `native` اشتباه می‌کند، `json` را امتحان کنید.

---

## ۲. گفتار به متن (`STT_*`)

مرورگر صدای مشتری را بعد از تمام شدن جمله به شکل **WAV، تک‌کاناله، ۱۶ کیلوهرتز، ۱۶ بیت** می‌فرستد.

### `STT_PROVIDER=http` — هر سرویس با آپلود فایل

برنامه این درخواست را می‌فرستد:

```
POST {STT_URL}
Authorization: Bearer {STT_API_KEY}           ← قابل تغییر با STT_AUTH_HEADER / STT_AUTH_PREFIX
Content-Type: multipart/form-data
  {STT_FILE_FIELD}=<فایل speech.wav>
  + فیلدهای STT_EXTRA_FIELDS
```

و متن را از مسیر `STT_RESPONSE_PATH` در پاسخ JSON برمی‌دارد. اگر پاسخ `{"data": {"text": "سلام"}}` است، مسیر `data.text` می‌شود.

مستندات سرویس (مثلاً آوانگار، فرساوا یا هر سرویس ایرانی دیگر) را باز کنید و این‌ها را پیدا کنید: آدرس endpoint، نام فیلد فایل، هدر و شکل کلید، فیلدهای لازم دیگر، و جای متن در پاسخ. نمونه‌ی **فرضی**:

```env
STT_PROVIDER=http
STT_URL=https://<آدرس سرویس>/speech-to-text
STT_API_KEY=<کلید>
STT_AUTH_HEADER=gateway-token
STT_AUTH_PREFIX=
STT_FILE_FIELD=audio
STT_EXTRA_FIELDS={"language":"fa"}
STT_RESPONSE_PATH=data.text
```

اگر سرویس فهرست کلمه‌ی کلیدی (hotwords) می‌گیرد، نام خودروها را با `{{vocab}}` بدهید، مثلاً `STT_EXTRA_FIELDS={"language":"fa","hotwords":"{{vocab}}"}`. جزئیات: [فهم نام خودرو](car-names.md).

اگر سرویس فایل را با لینک یا base64 در JSON می‌خواهد یا پردازشش غیرهمزمان است (اول شناسه، بعد نتیجه)، یک تابع کوچک در `web/src/lib/providers/stt.ts` اضافه کنید؛ ساختار آن برای همین ساده نگه داشته شده است.

### `STT_PROVIDER=openai` — Whisper روی سرور خودتان

سرورهای سازگار با `/v1/audio/transcriptions` (مثل speaches یا faster-whisper-server) با مدل Whisper large-v3 فارسی را خوب می‌فهمند؛ برای سرعت کافی کارت گرافیک لازم است.

```env
STT_PROVIDER=openai
STT_BASE_URL=http://<سرور>:8000/v1
STT_MODEL=<نام مدل در آن سرور>
```

نام خودروهای موجودی و بازار با فیلد `prompt` همراه هر صدا فرستاده می‌شود تا Whisper آن‌ها را درست بنویسد (`STT_PROMPT=auto`). جزئیات: [فهم نام خودرو](car-names.md).

---

## ۳. متن به گفتار (`TTS_*`)

برنامه قبل از ارسال، متن را برای خواندن آماده می‌کند: قیمت و کارکرد با حروف، شماره تلفن گروه‌گروه، بدون علامت‌ها و ایموجی.

### `TTS_PROVIDER=http` — هر سرویس ایرانی

```
POST {TTS_URL}
Content-Type: application/json
Authorization: Bearer {TTS_API_KEY}           ← قابل تغییر با TTS_AUTH_HEADER / TTS_AUTH_PREFIX
<بدنه از TTS_BODY_TEMPLATE؛ {{text}} با متن جایگزین می‌شود>
```

نوع پاسخ (`TTS_RESPONSE_TYPE`):

| مقدار | یعنی |
|---|---|
| `audio` | خود پاسخ فایل صوتی است (mp3/wav/ogg) |
| `json-url` | پاسخ JSON است و لینک فایل در مسیر `TTS_RESPONSE_PATH` است |
| `json-base64` | پاسخ JSON است و صدا به شکل base64 در مسیر `TTS_RESPONSE_PATH` است |

نمونه‌ی **فرضی** (برای سرویسی مثل آریانا؛ نام فیلدها را از مستندات خودش بردارید):

```env
TTS_PROVIDER=http
TTS_URL=https://<آدرس سرویس>/tts
TTS_API_KEY=<کلید>
TTS_BODY_TEMPLATE={"text":"{{text}}","speaker":"female1","speed":1.0,"format":"mp3"}
TTS_RESPONSE_TYPE=json-base64
TTS_RESPONSE_PATH=data.audio
```

### `TTS_PROVIDER=openai` — روی سرور خودتان

هر سرور سازگار با `/v1/audio/speech` (مثلاً پوسته‌هایی که صداهای فارسی Piper را با این API ارائه می‌کنند):

```env
TTS_PROVIDER=openai
TTS_BASE_URL=http://<سرور>:8000/v1
TTS_MODEL=<مدل>
TTS_VOICE=<نام صدای فارسی>
```

---

## افزودن سرویسی که با هیچ‌کدام جور نیست

هر سرویس یک کلاس کوچک است:

- `web/src/lib/providers/stt.ts` — `transcribe(audio, mime, filename) → متن`
- `web/src/lib/providers/llm.ts` — `chat(پیام‌ها، ابزارها) → متن یا فراخوانی ابزار`
- `web/src/lib/providers/tts.ts` — `synthesize(متن) → فایل صوتی`

یک کلاس جدید بنویسید و در تابع `getStt` / `getLlm` / `getTts` با یک مقدار جدید برای `*_PROVIDER` برگردانید.
