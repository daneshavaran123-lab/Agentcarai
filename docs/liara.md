# راه‌اندازی روی لیارا (نمایشگاه خودرو داوودی، مشهد)

سه سرویس در لیارا، همه در یک **شبکه‌ی خصوصی**:

| سرویس | نوع در لیارا | دامنه (نمونه) |
|---|---|---|
| برنامه (صفحه‌ی تماس، پنل، API) | برنامه‌ی Next.js | `ai.davoudi.ir` |
| پایگاه داده | PostgreSQL | فقط شبکه‌ی خصوصی |
| پیامک‌ها، یادآوری‌ها، گزارش روزانه | برنامه‌ی آماده‌ی n8n | `n8n.davoudi.ir` |

> **دامنه‌ی اختصاصی لازم است.** طبق کد خط فرمان لیارا (`@liara/cli` نسخه‌ی 9.7)، برنامه‌هایی که اولین بار بعد از ۲۴ مرداد ۱۴۰۵ (2026-08-15) مستقر شده‌اند، زیردامنه‌ی پیش‌فرض `liara.run` را یک هفته بعد از استقرار از دست می‌دهند. یک دامنه (مثلاً `davoudi.ir`) آماده کنید و برای برنامه و n8n دو زیردامنه بسازید.

## ۰. پیش‌نیازها

```bash
npm install -g @liara/cli
liara login
```

رشته‌های تصادفی لازم را بسازید و جایی امن نگه دارید (هر کدام جدا):

```bash
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # SETTINGS_SECRET
openssl rand -hex 24   # N8N_WEBHOOK_SECRET
```

## ۱. شبکه‌ی خصوصی

```bash
liara network create --name davoudi-net
```

(یا از کنسول لیارا ← شبکه‌ها)

## ۲. پایگاه داده‌ی PostgreSQL

کنسول ← پایگاه داده ← ایجاد: **PostgreSQL** (نسخه‌ی ۱۶ یا جدیدتر)، شبکه‌ی `davoudi-net`، دسترسی عمومی خاموش.
یا با خط فرمان (نوع، نسخه و پلن را می‌پرسد):

```bash
liara db create --name davoudi-db --network davoudi-net
```

در صفحه‌ی پایگاه داده، بخش اطلاعات اتصال، **آدرس شبکه‌ی خصوصی** (URI) را کپی کنید؛ شکلش چیزی شبیه این است:
`postgresql://root:<رمز>@<شناسه‌ی پایگاه داده>:5432/postgres`

جدول‌ها را لازم نیست بسازید: برنامه در اولین اجرا خودش می‌سازد و با هر نسخه‌ی جدید به‌روز می‌کند.

## ۳. برنامه‌ی Next.js

کنسول ← برنامه‌ها ← ایجاد: پلتفرم **Next.js**، شناسه مثلاً `davoodi-aicar`، شبکه‌ی `davoudi-net`. یا:

```bash
liara app create --app davoodi-aicar --platform next --network davoudi-net
```

اگر شناسه‌ی دیگری انتخاب کردید، آن را در `web/liara.json` (کلید `app`) هم عوض کنید.

### متغیرهای محیطی

```bash
liara env set --app davoodi-aicar \
  "DATABASE_URL=postgresql://root:<رمز>@<شناسه‌ی پایگاه داده>:5432/postgres" \
  "ADMIN_PASSWORD=<رمز ورود پنل>" \
  "SESSION_SECRET=<رشته‌ی تصادفی>" \
  "SETTINGS_SECRET=<رشته‌ی تصادفی دیگر>" \
  "COOKIE_SECURE=true" \
  "TZ=Asia/Tehran" \
  "SEED_SAMPLE_CARS=false" \
  "N8N_WEBHOOK_SECRET=<رشته‌ی تصادفی>" \
  "N8N_WEBHOOK_BASE_URL=https://n8n.davoudi.ir/webhook"
```

سرویس‌های هوش مصنوعی را بعداً در پنل ← «سرویس‌های هوش مصنوعی» تعریف کنید، یا همین‌طور با متغیرهای `LLM_*`، `STT_*` و `TTS_*` (راهنما: [providers.md](providers.md)). تا وقتی مدل زبانی تعریف نشده، منشی در حالت نمایشی کار می‌کند. `SETTINGS_SECRET` کلیدهای API واردشده در پنل را رمز می‌کند؛ بعد از وارد کردن کلیدها عوضش نکنید.

پلتفرم Next.js لیارا `ffmpeg` ندارد: نمونه‌های «آزمون گفتار» را WAV بارگذاری کنید، وگرنه شبیه‌سازی تلفن روی آن‌ها اعمال نمی‌شود.

| متغیر | توضیح |
|---|---|
| `LIARA_AI_URL` و `LIARA_AI_KEY` | ساده‌ترین راه با هوش مصنوعی خود لیارا: نشانی پایه و کلید از پنل لیارا ← هوش مصنوعی. مدل زبانی و گفتار به متن هر دو با `google/gemini-3-flash-preview` (مدل صدا را مستقیم می‌شنود). اختیاری: `LIARA_AI_MODEL`، `LIARA_STT_MODEL` (`off` = بدون گفتار)، `LIARA_AI_REASONING`. اگر دیتفا هم باشد، هر بخش اول از لیارا می‌آید. صدای دستیار در پنل ← «امتحان صدا» انتخاب می‌شود ([providers.md](providers.md)) |
| `DITFA_API_KEY` | ساده‌ترین راه وصل کردن هوش مصنوعی: فقط کلید دیتفا. مدل زبانی `ditfa/fa-live-v1` و گفتار به متن (ویسپر، `whisper-1`) خودشان تنظیم می‌شوند و دکمه‌ی میکروفون ظاهر می‌شود. اختیاری: `DITFA_STT_MODEL` (نام دیگر مدل ویسپر، یا `off`)، `DITFA_LLM_MODEL`، و برای پاسخ صوتی `DITFA_TTS_MODEL` و `DITFA_TTS_VOICE`. هر متغیر `LLM_*`/`STT_*`/`TTS_*` و موتورهای پنل بر این مقدم‌اند ([providers.md](providers.md)) |
| `SEED_SAMPLE_CARS` | `true` فقط برای نمایش: اگر جدول خودروها خالی باشد ۱۲ خودروی نمونه اضافه می‌شود |
| `EMBED_ALLOWED_ORIGINS` | سایت‌هایی که می‌توانند ابزارک را نشان دهند، مثلاً `https://davoudi.ir https://www.davoudi.ir` (خالی = همه) |
| `PUBLIC_APP_URL` | اگر کد ابزارک در پنل دامنه‌ی اشتباه نشان داد: `https://ai.davoudi.ir` |
| `INTERNAL_API_TOKEN` | فقط برای وصل کردن خط تلفن ([telephony.md](telephony.md)) |
| `CHANNEL_API_KEY` | فقط برای API پیام: ربات بله/تلگرام، سرویس دایرکت، n8n ([channels.md](channels.md)) |
| `RATE_LIMIT_STARTS_PER_HOUR` | سقف شروع گفت‌وگو از هر آی‌پی در ساعت (پیش‌فرض ۳۰)؛ اگر مشتری‌های اینترنت موبایل به سقف خوردند بیشترش کنید |
| `DB_AUTO_MIGRATE` | `false` = ساخت/به‌روزرسانی خودکار جدول‌ها خاموش |
| `AVATAR_ENGINE_URL`، `AVATAR_ENGINE_TTS_KEY`، `AVATAR_ENGINE_KEY`، `AVATAR_ICE_SERVERS` | فقط برای چهره‌ی زنده با لب هم‌گام روی سرور GPU جدا ([live-avatar.md](live-avatar.md)) |

### استقرار

```bash
cd web
liara deploy
```

`liara.json` پلتفرم Next.js با Node 22 و آینه‌ی npm لیارا را تنظیم کرده است. خروجی برنامه `standalone` است (همان چیزی که لیارا برای Next.js می‌خواهد).

### استقرار از گیت‌هاب (بدون کامپیوتر)

اگر کامپیوتر در دسترس نیست، همین کار را گیت‌هاب انجام می‌دهد. همه‌ی مراحل با مرورگر گوشی هم شدنی است. گردش‌کار `.github/workflows/deploy-liara.yml` فقط با دکمه اجرا می‌شود، نه با هر تغییر کد. اول آزمون‌ها را اجرا می‌کند و فقط اگر قبول شدند مستقر می‌کند.

1. مراحل ۱ تا ۳ بالا را در کنسول لیارا انجام دهید: شبکه، پایگاه داده، ساخت برنامه‌ی `davoodi-aicar` و متغیرهای محیطی.
2. کنسول لیارا ← **API** ← یک کلید تازه بسازید. کلیدی که جایی (مثلاً در یک گفت‌وگو) فرستاده‌اید را باطل کنید.
3. مخزن در گیت‌هاب ← **Settings** ← **Secrets and variables** ← **Actions** ← **New repository secret**: نام `LIARA_API_TOKEN` و مقدار همان کلید. این مقدار رمز می‌شود و در لاگ‌ها نشان داده نمی‌شود.
4. مخزن ← **Actions** ← **Deploy to Liara** ← **Run workflow**. نام برنامه پیش‌فرض `davoodi-aicar` است.
5. پیشرفت کار در همان صفحه دیده می‌شود. لاگ برنامه در کنسول لیارا است.

> مخزن عمومی است: کلیدها فقط در Secrets گیت‌هاب یا متغیرهای محیطی لیارا، هرگز در فایل‌های مخزن. اجرای گردش‌کار فقط برای کسانی است که دسترسی نوشتن به مخزن دارند.

### استقرار با Drag & Drop (بدون کامپیوتر و بدون کلید)

گیت‌هاب با هر تغییر در پوشه‌ی `web/` یک فایل zip آماده می‌سازد (اول آزمون‌ها را اجرا می‌کند) و همیشه در این نشانی ثابت می‌گذارد:

`https://github.com/daneshavaran123-lab/Agentcarai/releases/download/liara-zip/davoodi-aicar.zip`

1. همین نشانی را در مرورگر گوشی باز کنید تا فایل دانلود شود.
2. کنسول لیارا ← برنامه‌ی `davoodi-aicar` ← **استقرار جدید** ← زبانه‌ی **Drag & Drop** ← فایل را بکشید و رها کنید (در گوشی: انتخاب فایل).
3. اگر تنظیمات پرسید: پلتفرم Next.js، درگاه `3000`، نسخه‌ی Node ۲۲.
4. بعد از بارگذاری، صفحه‌ی تاریخچه‌ی برنامه باز می‌شود و پیشرفت ساخت را نشان می‌دهد.

برای ساختن دوباره‌ی فایل بدون تغییر کد: **Actions** ← **Liara zip (drag and drop)** ← **Run workflow**. اگر کنسول لیارا `next.config` را بازنویسی کند هم ساخت درست می‌ماند: Tailwind از `postcss.config.mjs` ساخته می‌شود و محافظت قاب‌گذاری پنل در `src/proxy.ts` هم هست.

## ۴. دامنه و HTTPS

کنسول ← برنامه‌ی `davoodi-aicar` ← **دامنه‌ها** ← افزودن `ai.davoudi.ir`. رکوردی را که لیارا نشان می‌دهد در DNS دامنه ثبت کنید و گواهی SSL رایگان را فعال کنید.

**میکروفون فقط روی HTTPS کار می‌کند**؛ تا SSL فعال نشده، تماس صوتی نمی‌شود (تماس متنی کار می‌کند).

## ۵. اولین ورود

1. `https://ai.davoudi.ir/admin` ← رمز `ADMIN_PASSWORD`
2. **تنظیمات**: آدرس دقیق، تلفن، ساعت کاری، موبایل فروشنده و مدیر، شرایط اقساط و معاوضه
3. **تنظیمات ← آواتار**: نام دستیار (مثلاً «سارا»)، شخصیت آماده یا تصویر اختصاصی، رنگ ([avatar.md](avatar.md))
4. **موجودی خودرو**: فایل نمونه‌ی اکسل را بگیرید، پر کنید و بارگذاری کنید
5. «📞 تست تماس» در منوی پنل

## ۶. n8n (پیامک‌ها)

1. کنسول ← **برنامه‌های آماده** ← n8n، در شبکه‌ی `davoudi-net`
2. دامنه‌ی `n8n.davoudi.ir` را مثل مرحله‌ی ۴ اضافه کنید و SSL را فعال کنید
3. متغیرهای محیطی برنامه‌ی n8n (شناسه‌ی آن را جای `<n8n-app>` بگذارید):

   ```bash
   liara env set --app <n8n-app> \
     "N8N_BLOCK_ENV_ACCESS_IN_NODE=false" \
     "GENERIC_TIMEZONE=Asia/Tehran" \
     "TZ=Asia/Tehran" \
     "APP_URL=https://ai.davoudi.ir" \
     "N8N_WEBHOOK_SECRET=<همان رشته‌ی برنامه>" \
     "KAVENEGAR_API_KEY=<کلید کاوه‌نگار>" \
     "KAVENEGAR_SENDER=<شماره‌ی خط ارسال>"
   ```

   - `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` لازم است: ورکفلوها کلیدها را از متغیرهای محیطی می‌خوانند
   - اگر نشانی وبهوک‌ها در n8n با دامنه‌ی شما نبود، `WEBHOOK_URL=https://n8n.davoudi.ir/` را هم اضافه کنید
   - تا `KAVENEGAR_API_KEY` خالی است، پیامکی ارسال نمی‌شود و فقط با وضعیت «ارسال نشد» در پنل ← پیامک‌ها ثبت می‌شود
4. در n8n حساب مدیر بسازید، چهار فایل `n8n/workflows/*.json` را با **Import from File** وارد کنید و هر کدام را **Publish** کنید (در نسخه‌های قدیمی‌تر n8n: **Active**)
5. یک تماس آزمایشی بگیرید و تمام کنید؛ در n8n ← Executions باید اجرای «پیامک بعد از تماس» دیده شود و در پنل ← پیامک‌ها هم ثبت شود

n8n به پایگاه داده وصل نمی‌شود؛ همه‌چیز را از API برنامه (`APP_URL`) با رمز `N8N_WEBHOOK_SECRET` می‌گیرد. جزئیات: [n8n.md](n8n.md).

## ۷. ابزارک روی سایت نمایشگاه

کد آماده در پنل ← تنظیمات ← «افزودن دستیار به سایت نمایشگاه»:

```html
<script src="https://ai.davoudi.ir/widget.js" defer></script>
```

## به‌روزرسانی و نگهداری

- نسخه‌ی جدید: دوباره `cd web && liara deploy`؛ تغییرات پایگاه داده خودکار اعمال می‌شود (`[db] migration ... applied` در لاگ)
- لاگ‌ها: `liara logs --app davoodi-aicar` (یا کنسول ← لاگ‌ها)
- پشتیبان پایگاه داده: کنسول ← پایگاه داده ← پشتیبان‌گیری

## اشکال‌یابی

| مشکل | راه‌حل |
|---|---|
| خطای ساخت «Could not modify config file» یا «Module not found» در `@eshaz/web-worker` | لیارا نباید `next.config` را بازنویسی کند (وگرنه تنظیم‌های برنامه، از جمله بسته‌های بیرونی و سرآیندهای امنیتی، از بین می‌روند). `"modifyConfig": false` زیر `next` در `liara.json` هست و خروجی `standalone` در `next.config.ts` تنظیم شده |
| «Could not find the app» در استقرار از گیت‌هاب | نام برنامه را همان‌طور که در نشانی `نام.liara.run` آمده بدهید، نه نام تیم. برنامه‌های داخل تیم خودکار پیدا می‌شوند |
| نصب بسته‌ها کند است یا خطا می‌دهد | `"mirror": true` در `liara.json` هست؛ دوباره `liara deploy` کنید |
| سایت باز می‌شود ولی «شروع گفت‌وگو» کار نمی‌کند و مشتری پیام «گفت‌وگو همین الان در دسترس نیست» می‌بیند | تقریباً همیشه پایگاه داده است. وارد پنل شوید و صفحه‌ی **وضعیت سرور** (`/admin/status`) را باز کنید: علت (نشانی تنظیم نشده، وصل نمی‌شود، رمز اشتباه، نام پایگاه داده اشتباه، SSL) و راه رفعش را می‌گوید. از بیرون هم `/api/health` فقط نوع مشکل را برمی‌گرداند |
| `ECONNREFUSED` یا `ENOTFOUND` در لاگ برای پایگاه داده | برنامه و پایگاه داده باید در یک شبکه باشند و `DATABASE_URL` آدرس **شبکه‌ی خصوصی** باشد |
| دکمه‌ی تماس صدا نمی‌گیرد | سایت باید HTTPS باشد و مرورگر اجازه‌ی میکروفون داشته باشد |
| پیامک‌ها ثبت نمی‌شوند | `N8N_WEBHOOK_SECRET` در برنامه و n8n یکی باشد؛ `APP_URL` در n8n و `N8N_WEBHOOK_BASE_URL` در برنامه درست باشند؛ ورکفلوها Publish شده باشند |
| زیردامنه‌ی `liara.run` از کار افتاد | دامنه‌ی اختصاصی (مرحله‌ی ۴) |

## منابع

- [استقرار Next.js در لیارا](https://docs.liara.ir/paas/nextjs/getting-started/)
- [انتخاب نسخه‌ی Node در Next.js](https://docs.liara.ir/paas/nextjs/how-tos/choose-version/)
- [خطای Could not modify config file](https://docs.liara.ir/paas/nextjs/fix-common-errors/modify-config-file/)
- [اتصال Next.js به PostgreSQL](https://docs.liara.ir/paas/nextjs/how-tos/connect-to-db/postgresql/)
- [فایل liara.json](https://docs.liara.ir/paas/liarajson/)
- [PostgreSQL در لیارا](https://docs.liara.ir/dbaas/postgresql/)
- [n8n در لیارا](https://docs.liara.ir/one-click-apps/n8n/quick-start/)
