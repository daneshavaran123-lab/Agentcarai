// مهاجرت‌های پایگاه داده — به ترتیب و هر کدام فقط یک بار اجرا می‌شوند (جدول schema_migrations).
// برای تغییر ساختار، مهاجرت قبلی را تغییر ندهید؛ یک مهاجرت جدید به انتهای فهرست اضافه کنید.

export type Migration = { id: string; sql: string };

export const MIGRATIONS: Migration[] = [
  {
    id: "0001_init",
    sql: String.raw`
-- ============================================================
-- منشی تلفنی هوشمند نمایشگاه خودرو - ساختار دیتابیس (PostgreSQL 16)
-- ============================================================
-- اجرای دوباره‌ی این فایل امن است (IF NOT EXISTS).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- نرمال‌سازی متن فارسی برای جستجو: ارقام فارسی/عربی به لاتین، «ي/ك» عربی به فارسی،
-- نیم‌فاصله به فاصله، «آ» به «ا» و حروف کوچک.
CREATE OR REPLACE FUNCTION normalize_fa(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(
    translate(coalesce(t, ''),
      '۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩يكةآ' || chr(8204) || chr(8205),
      '01234567890123456789یکها  '),
    '\s+', ' ', 'g')))
$$;

-- تنظیمات فروشگاه و ایجنت (کلید/مقدار)
CREATE TABLE IF NOT EXISTS settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- سابقه‌ی آپلود فایل‌های اکسل موجودی
CREATE TABLE IF NOT EXISTS inventory_imports (
  id                bigserial PRIMARY KEY,
  filename          text,
  rows_total        int NOT NULL DEFAULT 0,
  rows_inserted     int NOT NULL DEFAULT 0,
  rows_updated      int NOT NULL DEFAULT 0,
  rows_failed       int NOT NULL DEFAULT 0,
  rows_deactivated  int NOT NULL DEFAULT 0,
  errors            jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- موجودی خودروها (منبع اصلی: فایل اکسل)
CREATE TABLE IF NOT EXISTS cars (
  id              bigserial PRIMARY KEY,
  code            text NOT NULL UNIQUE,          -- کد خودرو در اکسل
  brand           text NOT NULL,                 -- برند: پژو، سایپا، تویوتا ...
  model           text NOT NULL,                 -- مدل: ۲۰۶، شاهین، کمری ...
  trim            text,                          -- تیپ: تیپ ۲، GL، فول ...
  year            int,                           -- سال ساخت (همان عددی که در اکسل است)
  color           text,
  mileage_km      int,                           -- کارکرد؛ صفر برای خودروی صفر
  gearbox         text,                          -- دنده‌ای / اتوماتیک
  fuel            text,                          -- بنزینی / دوگانه‌سوز / هیبرید / برقی / دیزل
  body_type       text,                          -- سدان / هاچبک / شاسی‌بلند / کراس‌اوور / وانت
  condition       text,                          -- صفر / کارکرده
  body_status     text,                          -- وضعیت بدنه: بی‌رنگ، یک لکه رنگ ...
  price_toman     bigint,                        -- قیمت به تومان
  negotiable      boolean NOT NULL DEFAULT false,
  installment     boolean NOT NULL DEFAULT false,
  status          text NOT NULL DEFAULT 'available'
                  CHECK (status IN ('available', 'reserved', 'sold', 'hidden')),
  description     text,
  search_text     text GENERATED ALWAYS AS (
                    normalize_fa(brand || ' ' || model || ' ' || coalesce(trim, ''))
                  ) STORED,                      -- متن نرمال‌شده برای جستجو
  last_import_id  bigint REFERENCES inventory_imports(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cars_status_price_idx ON cars (status, price_toman);
CREATE INDEX IF NOT EXISTS cars_search_trgm_idx ON cars USING gin (search_text gin_trgm_ops);

-- مشتری‌ها (با شماره‌ی تلفن یکتا)
CREATE TABLE IF NOT EXISTS customers (
  id               bigserial PRIMARY KEY,
  phone            text UNIQUE,                  -- 09xxxxxxxxx
  name             text,
  notes            text,
  first_contact_at timestamptz NOT NULL DEFAULT now(),
  last_contact_at  timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- تماس‌ها (وب یا خط تلفن)
CREATE TABLE IF NOT EXISTS calls (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel          text NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'phone')),
  caller_number    text,                         -- شماره‌ی تماس‌گیرنده (در تماس تلفنی خودکار)
  customer_id      bigint REFERENCES customers(id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  started_at       timestamptz NOT NULL DEFAULT now(),
  last_activity_at timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  duration_sec     int,
  turns            int NOT NULL DEFAULT 0,
  outcome          text,                         -- appointment / lead / sell_request / callback / info / no_interaction
  interest_level   text CHECK (interest_level IN ('hot', 'warm', 'cold')),
  summary          text,                         -- خلاصه‌ی مکالمه
  state            jsonb NOT NULL DEFAULT '{}'::jsonb  -- اطلاعاتی که حین مکالمه جمع شده
);
CREATE INDEX IF NOT EXISTS calls_started_idx ON calls (started_at DESC);
CREATE INDEX IF NOT EXISTS calls_caller_idx ON calls (caller_number);
CREATE INDEX IF NOT EXISTS calls_customer_idx ON calls (customer_id);

-- پیام‌های هر تماس (متن کامل مکالمه)
CREATE TABLE IF NOT EXISTS call_messages (
  id           bigserial PRIMARY KEY,
  call_id      uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  role         text NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
  content      text NOT NULL DEFAULT '',
  tool_name    text,
  tool_args    jsonb,
  tool_result  jsonb,
  stt_ms       int,
  llm_ms       int,
  tts_ms       int,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_messages_call_idx ON call_messages (call_id, id);

-- نیاز/درخواست خرید مشتری (بودجه و مشخصات خودروی مورد نظر)
CREATE TABLE IF NOT EXISTS car_requests (
  id              bigserial PRIMARY KEY,
  customer_id     bigint REFERENCES customers(id) ON DELETE CASCADE,
  call_id         uuid REFERENCES calls(id) ON DELETE SET NULL,
  budget_min      bigint,
  budget_max      bigint,
  brand           text,
  model           text,
  body_type       text,
  condition       text,
  year_min        int,
  gearbox         text,
  payment_method  text,                          -- نقدی / اقساطی / معاوضه
  usage           text,                          -- شهری، خانوادگی، تاکسی اینترنتی ...
  notes           text,
  status          text NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'matched', 'contacted', 'closed')),
  matched_car_ids bigint[] NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS car_requests_status_idx ON car_requests (status);

-- وقت‌های بازدید / تست‌درایو / کارشناسی
CREATE TABLE IF NOT EXISTS appointments (
  id               bigserial PRIMARY KEY,
  customer_id      bigint REFERENCES customers(id) ON DELETE CASCADE,
  call_id          uuid REFERENCES calls(id) ON DELETE SET NULL,
  car_id           bigint REFERENCES cars(id) ON DELETE SET NULL,
  kind             text NOT NULL DEFAULT 'visit'
                   CHECK (kind IN ('visit', 'test_drive', 'inspection')),
  scheduled_at     timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'scheduled'
                   CHECK (status IN ('scheduled', 'confirmed', 'done', 'cancelled', 'no_show')),
  notes            text,
  reminder_sent_at timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS appointments_time_idx ON appointments (scheduled_at);

-- درخواست فروش یا معاوضه‌ی خودروی مشتری
CREATE TABLE IF NOT EXISTS sell_requests (
  id               bigserial PRIMARY KEY,
  customer_id      bigint REFERENCES customers(id) ON DELETE CASCADE,
  call_id          uuid REFERENCES calls(id) ON DELETE SET NULL,
  brand            text,
  model            text,
  year             int,
  mileage_km       int,
  color            text,
  condition_notes  text,
  asking_price     bigint,
  trade_in         boolean NOT NULL DEFAULT false, -- معاوضه با خودروی نمایشگاه
  status           text NOT NULL DEFAULT 'new'
                   CHECK (status IN ('new', 'contacted', 'inspected', 'bought', 'rejected')),
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- درخواست تماس فروشنده (وقتی مشتری می‌خواهد با انسان صحبت کند)
CREATE TABLE IF NOT EXISTS callback_requests (
  id              bigserial PRIMARY KEY,
  customer_id     bigint REFERENCES customers(id) ON DELETE CASCADE,
  call_id         uuid REFERENCES calls(id) ON DELETE SET NULL,
  reason          text,
  priority        text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'urgent')),
  preferred_time  text,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  handled_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- گزارش پیامک‌ها و اعلان‌ها (n8n اینجا ثبت می‌کند)
CREATE TABLE IF NOT EXISTS notifications (
  id                bigserial PRIMARY KEY,
  kind              text NOT NULL,               -- appointment_confirm / reminder / salesperson_alert / daily_report ...
  channel           text NOT NULL DEFAULT 'sms',
  recipient         text,
  message           text,
  status            text NOT NULL DEFAULT 'sent',
  provider_response jsonb,
  call_id           uuid REFERENCES calls(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);
`,
  },
  {
    id: "0002_default_settings",
    sql: String.raw`
INSERT INTO settings (key, value) VALUES
('shop', '{
  "name": "نمایشگاه خودرو داوودی",
  "city": "مشهد",
  "address": "مشهد",
  "phone": "",
  "salesPhone": "",
  "managerPhone": "",
  "hours": {
    "sat": "09:00-20:00",
    "sun": "09:00-20:00",
    "mon": "09:00-20:00",
    "tue": "09:00-20:00",
    "wed": "09:00-20:00",
    "thu": "09:00-14:00",
    "fri": ""
  },
  "appointmentSlotMinutes": 30,
  "appointmentsPerSlot": 2,
  "installmentTerms": "",
  "tradeIn": "معاوضه‌ی خودروی مشتری با خودروهای نمایشگاه پس از کارشناسی حضوری انجام می‌شود.",
  "extraInfo": ""
}'::jsonb),
('agent', '{
  "greeting": "سلام، وقتتون بخیر، {shop}. {assistant} هستم، بفرمایید.",
  "extraInstructions": ""
}'::jsonb)
ON CONFLICT (key) DO NOTHING;
`,
  },
  {
    id: "0003_assets",
    sql: String.raw`
-- فایل‌های بارگذاری‌شده از پنل (مثلاً تصویر آواتار)
CREATE TABLE IF NOT EXISTS assets (
  id         bigserial PRIMARY KEY,
  kind       text NOT NULL,
  mime       text NOT NULL,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
`,
  },
  {
    id: "0004_car_names",
    sql: String.raw`
-- متن خامی که سرویس تبدیل گفتار به متن شنید (content همان متن با نام خودروی اصلاح‌شده است)
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS heard text;

-- نام‌های دیگر هر خودرو (از ستون «نام‌های دیگر» اکسل) که در جستجو هم پیدا شود
ALTER TABLE cars ADD COLUMN IF NOT EXISTS aliases text;
DROP INDEX IF EXISTS cars_search_trgm_idx;
ALTER TABLE cars DROP COLUMN IF EXISTS search_text;
ALTER TABLE cars ADD COLUMN search_text text GENERATED ALWAYS AS (
  normalize_fa(brand || ' ' || model || ' ' || coalesce(trim, '') || ' ' || coalesce(aliases, ''))
) STORED;
CREATE INDEX IF NOT EXISTS cars_search_trgm_idx ON cars USING gin (search_text gin_trgm_ops);
`,
  },
  {
    id: "0005_channels",
    sql: String.raw`
-- گفت‌وگوی متنی (چت در سایت، اینستاگرام، اپلیکیشن و پیام‌رسان‌ها) کنار تماس صوتی
ALTER TABLE calls DROP CONSTRAINT IF EXISTS calls_channel_check;
ALTER TABLE calls ADD CONSTRAINT calls_channel_check CHECK (channel IN ('web', 'phone', 'chat'));

-- مشتری از کجا آمده: website / instagram / app / telegram / bale / ...
ALTER TABLE calls ADD COLUMN IF NOT EXISTS source text;
-- شناسه‌ی مشتری در سرویس بیرونی (مثلاً شناسه‌ی کاربر اینستاگرام یا چت بله) برای ادامه‌ی همان گفت‌وگو
ALTER TABLE calls ADD COLUMN IF NOT EXISTS external_user text;
CREATE INDEX IF NOT EXISTS calls_source_idx ON calls (source);
-- برای هر کاربر بیرونی فقط یک گفت‌وگوی باز
CREATE UNIQUE INDEX IF NOT EXISTS calls_external_active_idx ON calls (source, external_user)
  WHERE status = 'active' AND external_user IS NOT NULL;
`,
  },
  {
    id: "0006_stt_review_eval",
    sql: String.raw`
-- صدای مشتری برای بازبینی خطای تشخیص گفتار (فقط وقتی در پنل روشن باشد؛ بعد از چند روز خودکار پاک می‌شود)
CREATE TABLE IF NOT EXISTS call_audio (
  id         bigserial PRIMARY KEY,
  call_id    uuid NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  mime       text NOT NULL,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS call_audio_created_idx ON call_audio (created_at);

-- نتیجه‌ی موتورهای گفتار (اصلی/دوم، اطمینان، هم‌نظری درباره‌ی نام خودرو) و اصلاح مدیر
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS stt jsonb;
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS audio_id bigint REFERENCES call_audio(id) ON DELETE SET NULL;
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS corrected_text text;
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS corrected_car text;
ALTER TABLE call_messages ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
CREATE INDEX IF NOT EXISTS call_messages_review_idx ON call_messages (id DESC)
  WHERE role = 'user' AND (stt IS NOT NULL OR audio_id IS NOT NULL);

-- آزمون گفتار: نمونه‌های صوتی با متن درست
CREATE TABLE IF NOT EXISTS eval_samples (
  id           bigserial PRIMARY KEY,
  audio        bytea NOT NULL,
  mime         text NOT NULL,
  duration_ms  int,
  reference    text NOT NULL DEFAULT '',
  expected_car text,
  tags         text,
  source       text NOT NULL DEFAULT 'upload' CHECK (source IN ('upload', 'recording', 'call')),
  message_id   bigint REFERENCES call_messages(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS eval_runs (
  id          bigserial PRIMARY KEY,
  name        text,
  engines     jsonb NOT NULL,
  options     jsonb NOT NULL DEFAULT '{}'::jsonb,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed', 'stopped')),
  total       int NOT NULL DEFAULT 0,
  done        int NOT NULL DEFAULT 0,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS eval_results (
  run_id     bigint NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE,
  sample_id  bigint NOT NULL REFERENCES eval_samples(id) ON DELETE CASCADE,
  engine     text NOT NULL,
  text       text NOT NULL DEFAULT '',
  confidence real,
  ms         int,
  error      text,
  cer        real,
  wer        real,
  cars       text[],
  maybe      text[],
  outcome    text,
  detail     jsonb,
  PRIMARY KEY (run_id, sample_id, engine)
);
`,
  },
  {
    id: "0007_sales_consultant",
    sql: String.raw`
-- مشخصات هر مدل (نه هر خودرو) برای پیشنهاد و مقایسه: مصرف، نگهداری، قطعات، نقدشوندگی، امکانات
-- منبع: برگه‌ی «مشخصات مدل‌ها» در اکسل موجودی. دستیار فقط از همین‌ها مقایسه می‌کند.
CREATE TABLE IF NOT EXISTS car_specs (
  id               bigserial PRIMARY KEY,
  brand            text NOT NULL,
  model            text NOT NULL,
  trim             text,                         -- خالی یعنی همه‌ی تیپ‌های این مدل
  match_key        text GENERATED ALWAYS AS (normalize_fa(brand || ' ' || model)) STORED,
  trim_key         text GENERATED ALWAYS AS (normalize_fa(coalesce(trim, ''))) STORED,
  engine           text,
  fuel_city        numeric(4,1),                 -- لیتر در ۱۰۰ کیلومتر
  fuel_combined    numeric(4,1),
  maintenance      text CHECK (maintenance IN ('low', 'medium', 'high')),
  maintenance_note text,
  parts            text CHECK (parts IN ('easy', 'medium', 'hard')),
  resale           text CHECK (resale IN ('high', 'medium', 'low')),
  features         text,
  safety           text,
  pros             text,
  cons             text,
  suitable_for     text,                         -- شهری، خانوادگی، سفر، کار ...
  source_note      text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_key, trim_key)
);

-- پیگیری فروش: مرحله‌ی هر مشتری، فروشنده، پیگیری بعدی و نتیجه‌ی مذاکره
ALTER TABLE customers ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS stage text NOT NULL DEFAULT 'new';
ALTER TABLE customers ADD CONSTRAINT customers_stage_check
  CHECK (stage IN ('new', 'contacted', 'visit_booked', 'visited', 'negotiating', 'won', 'lost'));
ALTER TABLE customers ADD COLUMN IF NOT EXISTS stage_updated_at timestamptz;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS assigned_to text;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS next_followup_at timestamptz;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS deal_car text;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS deal_price bigint;
ALTER TABLE customers ADD COLUMN IF NOT EXISTS lost_reason text;
CREATE INDEX IF NOT EXISTS customers_stage_idx ON customers (stage, next_followup_at);

-- منبع مشتری‌های قبلی: از اولین گفت‌وگویش
UPDATE customers cu SET source = sub.src FROM (
  SELECT DISTINCT ON (customer_id) customer_id,
         COALESCE(source, CASE WHEN channel = 'phone' THEN 'phone' ELSE NULL END) AS src
    FROM calls WHERE customer_id IS NOT NULL ORDER BY customer_id, started_at
) sub WHERE sub.customer_id = cu.id AND cu.source IS NULL;
-- مشتری‌هایی که قبلاً وقت گرفته‌اند
UPDATE customers SET stage = 'visit_booked'
 WHERE id IN (SELECT customer_id FROM appointments WHERE status IN ('scheduled', 'confirmed'));
UPDATE customers SET stage = 'visited'
 WHERE id IN (SELECT customer_id FROM appointments WHERE status = 'done');

-- سابقه‌ی پیگیری‌های فروشنده
CREATE TABLE IF NOT EXISTS followups (
  id           bigserial PRIMARY KEY,
  customer_id  bigint NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind         text NOT NULL DEFAULT 'call' CHECK (kind IN ('call', 'message', 'sms', 'visit', 'note')),
  note         text,
  result       text,
  created_by   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS followups_customer_idx ON followups (customer_id, created_at DESC);

-- آزمون سناریوهای فروش پیش از انتشار عمومی
CREATE TABLE IF NOT EXISTS sales_test_runs (
  id          bigserial PRIMARY KEY,
  status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'done', 'failed')),
  llm         text,
  total       int NOT NULL DEFAULT 0,
  done        int NOT NULL DEFAULT 0,
  results     jsonb NOT NULL DEFAULT '[]'::jsonb,
  error       text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
`,
  },
  {
    id: "0008_sales_test_batch",
    sql: String.raw`
-- اجرای چندباره‌ی آزمون فروش برای داوری معیار پذیرش (همه‌ی اجراهای یک دسته با یک سرویس)
ALTER TABLE sales_test_runs ADD COLUMN IF NOT EXISTS batch text;
ALTER TABLE sales_test_runs ADD COLUMN IF NOT EXISTS batch_size int NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS sales_test_runs_batch_idx ON sales_test_runs (batch) WHERE batch IS NOT NULL;
`,
  },
  {
    id: "0009_live_avatar",
    sql: String.raw`
-- جلسه‌ی موتور آواتار زنده (سرور GPU) برای هر تماس؛ خالی = تماس بدون آواتار زنده
ALTER TABLE calls ADD COLUMN IF NOT EXISTS avatar_session text;
`,
  },
];

// مشخصات نمونه برای نمایش (همراه خودروهای نمونه)؛ تقریبی است و باید با اطلاعات نمایشگاه جایگزین شود
export const SAMPLE_SPECS_SQL = String.raw`
INSERT INTO car_specs (brand, model, trim, engine, fuel_city, fuel_combined, maintenance, maintenance_note, parts, resale, features, safety, pros, cons, suitable_for, source_note) VALUES
('پژو', '۲۰۷', NULL, '۱٫۶ لیتری TU5', 9.0, 7.5, 'low', 'سرویس دوره‌ای ارزان و همه‌جا', 'easy', 'high', 'سقف شیشه‌ای در تیپ پانوراما، شیشه‌برقی، سیستم صوتی', 'دو کیسه‌هوای جلو، ترمز ABS', 'قطعات فراوان و ارزان، نقدشوندگی بالا', 'فضای صندلی عقب محدود', 'شهری، اولین خودرو، خانواده‌ی کوچک', 'نمونه‌ی نمایشی (تقریبی)'),
('پژو', '۲۰۶', NULL, '۱٫۴ لیتری TU3', 8.5, 7.0, 'low', 'از ارزان‌ترین‌ها در نگهداری', 'easy', 'high', 'فرمان هیدرولیک، شیشه‌برقی جلو', 'امکانات ایمنی پایه', 'مصرف کم، قطعات ارزان، فروش راحت', 'امکانات و ایمنی پایه، فضای کم', 'شهری، اولین خودرو', 'نمونه‌ی نمایشی (تقریبی)'),
('پژو', 'پارس', NULL, '۱٫۶ لیتری TU5', 10.0, 8.3, 'low', 'قطعات همه‌جا پیدا می‌شود', 'easy', 'high', 'کولر، فرمان هیدرولیک، شیشه‌برقی', 'دو کیسه‌هوای جلو، ترمز ABS', 'صندوق و کابین جادار، نقدشوندگی بالا', 'طراحی قدیمی، مصرف کمی بیشتر', 'خانوادگی، سفر، کار', 'نمونه‌ی نمایشی (تقریبی)'),
('سایپا', 'شاهین', NULL, '۱٫۵ لیتری', 8.5, 7.0, 'low', NULL, 'medium', 'medium', 'نمایشگر لمسی، سنسور دنده‌عقب', 'کیسه‌هوای جلو، ترمز ABS', 'طراحی جدید، مصرف مناسب', 'نقدشوندگی کمتر از پژوها', 'شهری، خانوادگی', 'نمونه‌ی نمایشی (تقریبی)'),
('سایپا', 'کوییک', NULL, '۱٫۵ لیتری، گیربکس CVT در تیپ اتوماتیک', 9.0, 7.5, 'low', NULL, 'easy', 'medium', 'نمایشگر لمسی، گیربکس اتوماتیک در تیپ R', 'کیسه‌هوای جلو، ترمز ABS', 'ارزان‌ترین گزینه‌های اتوماتیک، مناسب ترافیک شهری', 'فضای عقب کم، بدنه‌ی سبک', 'شهری، اولین خودرو', 'نمونه‌ی نمایشی (تقریبی)'),
('ایران خودرو', 'دنا پلاس', NULL, '۱٫۷ لیتری توربو، گیربکس اتوماتیک ۶ سرعته', 11.0, 8.8, 'medium', 'سرویس گیربکس اتوماتیک هزینه‌ی بیشتری دارد', 'medium', 'high', 'کروز کنترل، دوربین دنده‌عقب، نمایشگر لمسی', 'کیسه‌هوای جلو و جانبی، ترمز ABS، کنترل پایداری', 'شتاب خوب، کابین جادار، تقاضای بالا در بازار', 'مصرف بیشتر از مدل‌های غیرتوربو', 'خانوادگی، سفر', 'نمونه‌ی نمایشی (تقریبی)'),
('ایران خودرو', 'تارا', NULL, '۱٫۶ لیتری، گیربکس اتوماتیک', 10.0, 8.0, 'medium', NULL, 'medium', 'high', 'نمایشگر لمسی، دوربین دنده‌عقب، استارت دکمه‌ای', 'کیسه‌هوای جلو، ترمز ABS، کنترل پایداری', 'کابین مدرن، مصرف مناسب، تقاضای بالا', 'صندوق کوچک‌تر از رقبا', 'شهری، خانوادگی', 'نمونه‌ی نمایشی (تقریبی)'),
('کرمان موتور', 'جک S5', NULL, 'توربو، گیربکس اتوماتیک', 12.0, 10.0, 'medium', NULL, 'medium', 'medium', 'سانروف، دوربین دنده‌عقب، کروز کنترل', 'کیسه‌هوای جلو و جانبی، ترمز ABS', 'شاسی‌بلند جادار با قیمت مناسب', 'مصرف بالاتر، افت قیمت بیشتر از خودروهای داخلی', 'خانوادگی، سفر', 'نمونه‌ی نمایشی (تقریبی)'),
('مدیران خودرو', 'فونیکس تیگو ۷ پرو', NULL, '۱٫۵ لیتری توربو، گیربکس اتوماتیک', 10.0, 8.0, 'medium', 'تا پایان گارانتی سرویس‌ها در نمایندگی', 'medium', 'medium', 'نمایشگر بزرگ، دوربین ۳۶۰ درجه، سانروف، کروز کنترل', 'شش کیسه‌هوا، ترمز ABS، کنترل پایداری', 'صفر کیلومتر با گارانتی، امکانات رفاهی زیاد', 'قیمت بالاتر، افت قیمت در سال‌های اول', 'خانوادگی، سفر', 'نمونه‌ی نمایشی (تقریبی)'),
('تویوتا', 'کمری', NULL, '۲٫۵ لیتری هیبرید', 5.5, 5.5, 'medium', 'باتری هیبرید و قطعات اصلی گران است', 'hard', 'high', 'سیستم هیبرید، کروز کنترل، صندلی برقی', 'چند کیسه‌هوا، ترمز ABS، کنترل پایداری', 'مصرف بسیار کم، دوام و کیفیت ساخت بالا', 'قطعات گران و گاهی کمیاب', 'خانوادگی، سفر، کاری', 'نمونه‌ی نمایشی (تقریبی)'),
('هیوندای', 'توسان', NULL, '۲٫۴ لیتری', 13.0, 10.5, 'high', 'قطعات وارداتی و گران', 'hard', 'medium', 'سانروف، کنترل صوتی روی فرمان', 'کیسه‌هوای جلو و جانبی، ترمز ABS', 'شاسی‌بلند خوش‌ساخت با خرابی کم', 'مصرف بالا، قطعات گران', 'خانوادگی، سفر', 'نمونه‌ی نمایشی (تقریبی)'),
('سایپا', 'پراید', NULL, '۱٫۳ لیتری، دوگانه‌سوز', 8.0, 7.0, 'low', 'کم‌هزینه‌ترین نگهداری', 'easy', 'high', 'دوگانه‌سوز (بنزین و گاز)', 'امکانات ایمنی پایه', 'نگهداری بسیار ارزان، مناسب کار', 'ایمنی و امکانات پایین', 'کار، تاکسی اینترنتی، اولین خودرو', 'نمونه‌ی نمایشی (تقریبی)')
ON CONFLICT (match_key, trim_key) DO NOTHING;
`;

// خودروهای نمونه برای نمایش؛ فقط با SEED_SAMPLE_CARS=true و وقتی جدول خودروها خالی است
export const SAMPLE_CARS_SQL = String.raw`
INSERT INTO cars (code, brand, model, trim, year, color, mileage_km, gearbox, fuel, body_type, condition, body_status, price_toman, negotiable, installment, description) VALUES
('S-101', 'پژو', '۲۰۷', 'دنده‌ای پانوراما', 1403, 'سفید', 0, 'دنده‌ای', 'بنزینی', 'هاچبک', 'صفر', 'بی‌رنگ', 1150000000, false, true, 'نمونه'),
('S-102', 'پژو', '۲۰۶', 'تیپ ۲', 1401, 'نقره‌ای', 45000, 'دنده‌ای', 'بنزینی', 'هاچبک', 'کارکرده', 'یک لکه رنگ', 780000000, true, false, 'نمونه'),
('S-103', 'پژو', 'پارس', 'TU5', 1402, 'مشکی', 30000, 'دنده‌ای', 'بنزینی', 'سدان', 'کارکرده', 'بی‌رنگ', 950000000, true, true, 'نمونه'),
('S-104', 'سایپا', 'شاهین', 'G', 1403, 'سفید', 8000, 'دنده‌ای', 'بنزینی', 'سدان', 'کارکرده', 'بی‌رنگ', 890000000, true, true, 'نمونه'),
('S-105', 'سایپا', 'کوییک', 'R اتوماتیک', 1402, 'قرمز', 22000, 'اتوماتیک', 'بنزینی', 'هاچبک', 'کارکرده', 'بی‌رنگ', 720000000, true, false, 'نمونه'),
('S-106', 'ایران خودرو', 'دنا پلاس', 'توربو اتوماتیک', 1403, 'خاکستری', 0, 'اتوماتیک', 'بنزینی', 'سدان', 'صفر', 'بی‌رنگ', 1650000000, false, true, 'نمونه'),
('S-107', 'ایران خودرو', 'تارا', 'اتوماتیک V4', 1403, 'سفید', 5000, 'اتوماتیک', 'بنزینی', 'سدان', 'کارکرده', 'بی‌رنگ', 1490000000, true, true, 'نمونه'),
('S-108', 'کرمان موتور', 'جک S5', 'اتوماتیک', 1401, 'مشکی', 60000, 'اتوماتیک', 'بنزینی', 'شاسی‌بلند', 'کارکرده', 'دو لکه رنگ', 1700000000, true, false, 'نمونه'),
('S-109', 'مدیران خودرو', 'فونیکس تیگو ۷ پرو', 'پریمیوم', 1403, 'سفید', 0, 'اتوماتیک', 'بنزینی', 'شاسی‌بلند', 'صفر', 'بی‌رنگ', 2950000000, false, true, 'نمونه'),
('S-110', 'تویوتا', 'کمری', 'هیبرید GLX', 2018, 'سفید', 95000, 'اتوماتیک', 'هیبرید', 'سدان', 'کارکرده', 'بی‌رنگ', 3900000000, true, false, 'نمونه'),
('S-111', 'هیوندای', 'توسان', 'ix35', 2015, 'نقره‌ای', 140000, 'اتوماتیک', 'بنزینی', 'شاسی‌بلند', 'کارکرده', 'گلگیر تعویض', 2300000000, true, false, 'نمونه'),
('S-112', 'سایپا', 'پراید', '۱۳۱ SE', 1398, 'سفید', 120000, 'دنده‌ای', 'دوگانه‌سوز', 'سدان', 'کارکرده', 'چند لکه رنگ', 390000000, true, false, 'نمونه')
ON CONFLICT (code) DO NOTHING;
`;
