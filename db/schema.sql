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
