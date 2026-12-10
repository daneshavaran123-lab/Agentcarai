# دستیار روی سایت، اینستاگرام، اپلیکیشن و پیام‌رسان‌ها

یک دستیار، چند جا. همه‌ی گفت‌وگوها (صوتی یا متنی) در پنل ← «تماس‌ها» ثبت می‌شوند و نشان می‌دهند مشتری از کجا آمده است. کد و لینک‌های آماده در پنل ← **کانال‌ها** است.

در مثال‌ها نشانی برنامه `https://ai.davoudi.ir` فرض شده است؛ نشانی خودتان را بگذارید.

| کجا | روش | چه لازم است |
|---|---|---|
| سایت نمایشگاه | ابزارک یک‌خطی | فقط HTTPS |
| اینستاگرام و واتس‌اپ | لینک دستیار در جواب دایرکت، بیو، استوری و پیام واتس‌اپ | هیچ |
| دایرکت خودکار اینستاگرام | **فعلاً متوقف**؛ API پیام + سرویس دایرکت شما | بخش ۲ |
| اپلیکیشن اندروید و iOS | صفحه‌ی WebView، یا API برای صفحه‌ی اختصاصی | اجازه‌ی میکروفون در اپلیکیشن |
| بله، تلگرام، ایتا، روبیکا | ربات + API پیام (مثلاً با n8n) | `CHANNEL_API_KEY` |

## مبدأ (source) و گفت‌وگوی متنی

- هر لینک می‌تواند `?source=<نام>` داشته باشد: فقط حروف کوچک انگلیسی، عدد، `-` و `_` (حداکثر ۲۴ حرف). نام‌های آشنا در پنل فارسی نشان داده می‌شوند: `website` سایت، `instagram` اینستاگرام، `ig_dm` دایرکت اینستاگرام، `ig_story` استوری اینستاگرام، `app` اپلیکیشن، `telegram`، `bale`، `eitaa`، `rubika`، `whatsapp`، `sms`، `qr`. هر نام دیگری (مثلاً `banner1`) همان‌طور نشان داده می‌شود.
- اگر لینکی **بدون** `source` داخل مرورگر اینستاگرام باز شود، یا مشتری از اینستاگرام (`l.instagram.com`) به آن رسیده باشد، `instagram` ثبت می‌شود. همین برای تلگرام.
- صفحه‌ی تماس دو دکمه دارد: **تماس صوتی** و **گفت‌وگوی متنی**. گفت‌وگوی متنی میکروفون نمی‌خواهد و دستیار پاسخ را کوتاه و خوانا می‌نویسد (نه با لحن گفتاری). `?mode=chat` گفت‌وگوی متنی را گزینه‌ی اول می‌کند.
- داخل مرورگر اینستاگرام، فیسبوک و تلگرام، گفت‌وگوی متنی خودکار گزینه‌ی اول است، چون این برنامه‌ها معمولاً اجازه‌ی میکروفون نمی‌دهند. اگر مشتری «تماس صوتی» را بزند و میکروفون در دسترس نباشد، تماس نیمه‌کاره ساخته نمی‌شود و یک راهنمای ساده نشان داده می‌شود:
  - آیفون: «روی ⋯ بزنید ← باز کردن در مرورگر خارجی»
  - اندروید: «روی ⋮ بزنید ← باز کردن در Chrome»، به‌اضافه‌ی دکمه‌ی **باز کردن در کروم** که همین صفحه را با همان `source` در کروم باز می‌کند
  - دکمه‌ی **کپی لینک** و دکمه‌ی **همین‌جا گفت‌وگوی متنی**
- پنل ← کانال‌ها جدولی دارد که نشان می‌دهد هر مبدأ در ۳۰ روز گذشته چند گفت‌وگو و چند وقت یا درخواست آورده است. در «تماس‌ها» هم می‌توانید بر اساس مبدأ فیلتر کنید.

## ۱. سایت نمایشگاه

```html
<script src="https://ai.davoudi.ir/widget.js" defer></script>
```

| ویژگی اختیاری | کار |
|---|---|
| `data-source="website"` | نام این سایت در گزارش (اگر چند سایت دارید، برای هر کدام نام جدا) |
| `data-mode="chat"` | گفت‌وگوی متنی گزینه‌ی اول باشد |
| `data-label`، `data-color`، `data-position` | متن، رنگ و محل دکمه |

برای اینکه فقط سایت‌های خودتان بتوانند ابزارک را نشان دهند: `EMBED_ALLOWED_ORIGINS="https://davoudi.ir https://www.davoudi.ir"`.

## ۲. اینستاگرام و واتس‌اپ: لینک دستیار

مسیر کار:

```
مشتری در دایرکت پیام می‌دهد ← مسئول پیج لینک دستیار را می‌فرستد ← مشتری لینک را باز می‌کند
← بدون ثبت‌نام، متنی یا صوتی با دستیار صحبت می‌کند ← گفت‌وگو، نام و شماره‌اش در پنل ثبت می‌شود
```

| کجا | لینک |
|---|---|
| جواب دایرکت | `https://ai.davoudi.ir/call?source=ig_dm` |
| بیو | `https://ai.davoudi.ir/call?source=instagram` |
| استیکر لینک استوری و هایلایت | `https://ai.davoudi.ir/call?source=ig_story` |
| واتس‌اپ | `https://ai.davoudi.ir/call?source=whatsapp` |

در پنل ← کانال‌ها یک **پیام آماده برای جواب دایرکت** هست (سلام، یک جمله توضیح و لینک) که با یک دکمه کپی می‌شود. آن را در پیام‌های آماده‌ی دایرکت (Saved replies) اینستاگرام هم ذخیره کنید.

وقتی لینک در دایرکت یا واتس‌اپ فرستاده می‌شود، پیش‌نمایش آن عنوان «گفت‌وگو با مشاور فروش <نام نمایشگاه>» و توضیح کوتاه دارد.

در پنل:

- **تماس‌ها:** هر گفت‌وگو با برچسب مبدأ، مثلاً «دایرکت اینستاگرام · گفت‌وگوی متنی» یا «اینستاگرام · تماس صوتی اینترنتی»، با متن کامل.
- **مشتری‌ها:** اگر مشتری نام و شماره داد، مشتری ساخته و گفت‌وگو به او وصل می‌شود. منبع اولین گفت‌وگو (مثلاً «دایرکت اینستاگرام») روی مشتری می‌ماند.
- **پیگیری فروش و داشبورد:** مرحله‌ی هر مشتری تا خرید، و قیف فروش ۳۰ روز به تفکیک منبع (گفت‌وگو ← شماره داد ← وقت بازدید ← بازدید ← خرید). این نشان می‌دهد لینک اینستاگرام چقدر فروش واقعی آورده است ([راهنما](sales.md#۴-پیگیری-فروش-در-پنل)).
- **کانال‌ها:** آمار هر مبدأ در ۳۰ روز.

### پاسخ خودکار خود دایرکت (فعلاً متوقف)

طبق تصمیم پروژه، فعلاً روی پاسخ خودکار داخل دایرکت کار نمی‌شود و لینک بالا جایگزین آن است. این بخش فقط برای آینده نگه داشته شده است.

اتصال رسمی دایرکت اینستاگرام از راه API متا (Meta) است و این شرایط را دارد:

- اینستاگرام و سرورهای متا در ایران فیلترند؛ سرور لیارا (داخل ایران) به API متا دسترسی ندارد، پس یک واسط بیرون از ایران لازم است.
- ساختن اپ در متا، حساب حرفه‌ای (Business) اینستاگرام، گرفتن مجوزهای پیام و بررسی اپ توسط متا لازم است. شرایط استفاده‌ی متا درباره‌ی کاربران و کسب‌وکارهای ایرانی را پیش از انتخاب این راه بررسی کنید.

اگر سرویس پاسخ‌گویی دایرکتی دارید که برای هر پیام یک وب‌هوک صدا می‌زند، کافی است آن پیام را (مستقیم یا با n8n) به **API پیام** (بخش ۴) بفرستید و `reply` را به مشتری برگردانید؛ `source` را `instagram` و `user` را شناسه‌ی کاربر اینستاگرام بگذارید.

## ۳. اپلیکیشن اندروید و iOS

### راه ساده: صفحه‌ی WebView

نشانی `https://ai.davoudi.ir/embed?source=app` را در یک صفحه‌ی WebView باز کنید (نسخه‌ی جمع‌وجور، بدون سربرگ). گفت‌وگوی متنی بدون هیچ تنظیمی کار می‌کند. برای **تماس صوتی** اپلیکیشن باید اجازه‌ی میکروفون را به WebView بدهد:

**اندروید (Kotlin)** — در `AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
```

```kotlin
class AssistantActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var pending: PermissionRequest? = null

    private val askMic = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pending?.let { if (granted) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
        pending = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        setContentView(webView)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                // فقط به صفحه‌ی دستیار و فقط میکروفون
                if (request.origin.host != "ai.davoudi.ir" ||
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) {
                    request.deny(); return
                }
                if (ContextCompat.checkSelfPermission(this@AssistantActivity, Manifest.permission.RECORD_AUDIO)
                    == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    pending = request
                    askMic.launch(Manifest.permission.RECORD_AUDIO)
                }
            }
        }
        webView.loadUrl("https://ai.davoudi.ir/embed?source=app")
    }
}
```

**iOS (Swift، iOS 15 به بعد)** — در `Info.plist` کلید `NSMicrophoneUsageDescription` را با متنی مثل «برای صحبت با مشاور نمایشگاه» اضافه کنید:

```swift
let config = WKWebViewConfiguration()
config.allowsInlineMediaPlayback = true
config.mediaTypesRequiringUserActionForPlayback = []
let webView = WKWebView(frame: .zero, configuration: config)
webView.uiDelegate = self
webView.load(URLRequest(url: URL(string: "https://ai.davoudi.ir/embed?source=app")!))

// WKUIDelegate: اجازه‌ی میکروفون فقط برای صفحه‌ی دستیار
func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
             initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
             decisionHandler: @escaping (WKPermissionDecision) -> Void) {
    decisionHandler(origin.host == "ai.davoudi.ir" && type == .microphone ? .grant : .deny)
}
```

**Flutter** (`webview_flutter` و `permission_handler`؛ مجوزهای اندروید و `NSMicrophoneUsageDescription` مثل بالا):

```dart
await Permission.microphone.request();
final controller = WebViewController(
  onPermissionRequest: (request) => request.grant(),
)
  ..setJavaScriptMode(JavaScriptMode.unrestricted)
  ..loadRequest(Uri.parse('https://ai.davoudi.ir/embed?source=app'));
if (controller.platform is AndroidWebViewController) {
  (controller.platform as AndroidWebViewController).setMediaPlaybackRequiresUserGesture(false);
}
```

**React Native** (`react-native-webview`؛ در اندروید مجوز `RECORD_AUDIO` در `AndroidManifest.xml`):

```jsx
<WebView
  source={{ uri: "https://ai.davoudi.ir/embed?source=app" }}
  javaScriptEnabled
  domStorageEnabled
  allowsInlineMediaPlayback
  mediaPlaybackRequiresUserAction={false}
  mediaCapturePermissionGrantType="grant"
/>
```

نکته‌ها:
- صفحه باید HTTPS باشد؛ روی HTTP میکروفون کار نمی‌کند.
- با بستن صفحه، گفت‌وگو خودکار بسته می‌شود و خلاصه‌اش در پنل ثبت می‌شود.
- اگر میکروفون در دسترس نباشد، صفحه خودش گفت‌وگوی متنی را پیشنهاد می‌کند.

### راه پیشرفته: صفحه‌ی گفت‌وگوی اختصاصی در اپلیکیشن

همان APIهای صفحه‌ی تماس، بدون کلید (با سقف درخواست برای هر آی‌پی):

| درخواست | بدنه | پاسخ |
|---|---|---|
| `POST /api/call/start` | `{"mode":"chat","source":"app"}` (برای تماس صوتی `mode` را نگذارید) | `{ callId, greeting, audio }` |
| `POST /api/call/turn` (JSON) | `{"callId":"…","text":"…","withAudio":false}` | `{ userText, reply, endCall, audio }` |
| `POST /api/call/turn` (multipart) | `callId`، `audio` (فایل WAV مونو ۱۶ کیلوهرتز)، `withAudio=true` | همان؛ `audio` = `{ mime, base64 }` صدای پاسخ |
| `POST /api/call/end` | `{"callId":"…"}` | — |

وقتی `endCall` برابر `true` بود، دستیار خداحافظی کرده است؛ `/api/call/end` را صدا بزنید.

اپراتورهای موبایل ایران به خیلی از کاربران یک آی‌پی مشترک می‌دهند؛ اگر کاربران اپلیکیشن پیام «تعداد تماس‌ها زیاد است» دیدند، `RATE_LIMIT_STARTS_PER_HOUR` (پیش‌فرض ۳۰) و `RATE_LIMIT_TURNS_PER_HOUR` (پیش‌فرض ۳۰۰) را بیشتر کنید (۰ = بدون سقف). اگر اپلیکیشن سرور خودش را دارد، می‌تواند به جای این‌ها از API پیام (بخش ۴) با شناسه‌ی کاربر خودش استفاده کند.

## ۴. API پیام (پیام‌رسان‌ها، سرویس دایرکت، n8n)

برای ارتباط سرور به سرور. اول یک کلید تصادفی بسازید (`openssl rand -hex 24`) و در متغیر `CHANNEL_API_KEY` سرور بگذارید (چند کلید با فاصله؛ هر کدام حداقل ۲۰ حرف). **این کلید را داخل کد اپلیکیشن یا سایت نگذارید.**

```bash
curl -X POST https://ai.davoudi.ir/api/channels/message \
  -H "Authorization: Bearer $CHANNEL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"source":"bale","user":"123456789","name":"علی","text":"سلام، ۲۰۶ دارید؟"}'
```

| فیلد | توضیح |
|---|---|
| `source` | لازم: نام کانال (`bale`، `telegram`، `instagram`، `app`، ...) |
| `user` | لازم: شناسه‌ی ثابت کاربر در آن کانال (مثلاً chat id)؛ حداکثر ۱۰۰ حرف |
| `text` | متن پیام (حداکثر ۱۰۰۰ حرف) |
| `name` | اختیاری: نام پروفایل؛ دستیار برای ثبت، نام را از خود مشتری می‌پرسد یا تأیید می‌گیرد |
| `phone` | اختیاری: شماره‌ی موبایل اگر کانال آن را دارد (مثلاً اشتراک شماره در بله)؛ مشتری با سابقه‌اش شناخته می‌شود |
| `audio` | اختیاری، فقط با `multipart/form-data`: پیام صوتی (تا ۱۰ مگابایت). قالب فایل باید برای سرویس گفتار به متن شما قابل خواندن باشد (پیام صوتی بله و تلگرام OGG/Opus است) |
| `end` | `true` = بستن گفت‌وگوی باز این کاربر |

پاسخ:

```json
{
  "conversationId": "…",
  "started": true,
  "greeting": "سلام، وقتتون بخیر…",
  "userText": "سلام، پژو ۲۰۶ دارید؟",
  "reply": "بله، یک پژو ۲۰۶ تیپ ۲ مدل ۱۴۰۱ داریم…",
  "ended": false
}
```

- هر کاربر (`source` + `user`) یک گفت‌وگوی باز دارد و دستیار پیام‌های قبلی‌اش را به خاطر دارد. بعد از `CHAT_IDLE_MINUTES` دقیقه بی‌پیامی (پیش‌فرض ۳۰)، یا وقتی دستیار خداحافظی کند (`ended: true`)، گفت‌وگو بسته و خلاصه می‌شود و رویداد `call-ended` به n8n می‌رود (مثل تماس). پیام بعدی گفت‌وگوی تازه‌ای شروع می‌کند.
- فقط `reply` را برای مشتری بفرستید؛ `greeting` برای وقتی است که بخواهید خوشامد را هم جدا بفرستید.
- پیام‌های هم‌زمان یک کاربر به ترتیب پردازش می‌شوند.
- سقف: `RATE_LIMIT_MESSAGES_PER_HOUR` پیام در ساعت برای هر کاربر (پیش‌فرض ۶۰). بعد از آن پاسخ 429 با یک `reply` مؤدبانه می‌آید که می‌توانید همان را بفرستید.
- خطاها: 401 کلید نادرست، 400 فیلد ناقص، 503 وقتی `CHANNEL_API_KEY` تنظیم نشده است.

### نمونه: ربات بله با n8n

API ربات بله مثل تلگرام است (نشانی `https://tapi.bale.ai/bot<توکن>/`). در n8n:

1. **Webhook** (POST) بسازید و نشانی‌اش را با `setWebhook` به ربات بدهید.
2. **HTTP Request** به `https://ai.davoudi.ir/api/channels/message` با هدر `Authorization: Bearer <کلید>` و بدنه‌ی JSON:
   `source` = `bale`، `user` = `{{$json.body.message.chat.id}}`، `name` = `{{$json.body.message.from.first_name}}`، `text` = `{{$json.body.message.text}}`
3. **HTTP Request** به `https://tapi.bale.ai/bot<توکن>/sendMessage` با `chat_id` = همان chat id و `text` = `{{$json.reply}}`.

برای پیام صوتی، فایل را با `getFile` بگیرید و به صورت `multipart/form-data` در فیلد `audio` بفرستید. ربات تلگرام هم همین‌طور است، ولی تلگرام در ایران فیلتر است و سروری که n8n روی آن است باید به `api.telegram.org` دسترسی داشته باشد.

## امنیت

- `CHANNEL_API_KEY` فقط روی سرور و n8n؛ اگر لو رفت، کلید تازه بسازید و قبلی را از متغیر حذف کنید.
- APIهای صفحه‌ی تماس کلید ندارند و برای هر آی‌پی سقف دارند؛ هزینه‌ی سرویس‌های هوش مصنوعی را در پنل سرویس‌دهنده هم زیر نظر داشته باشید.
- `EMBED_ALLOWED_ORIGINS` فقط نمایش داخل سایت‌های دیگر (iframe) را محدود می‌کند و روی WebView اپلیکیشن اثری ندارد.
