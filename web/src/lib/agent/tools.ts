// ابزارهایی که ایجنت در طول مکالمه صدا می‌زند.
// همه‌ی داده‌ها (قیمت، موجودی، وقت‌ها) مستقیماً از دیتابیس می‌آیند تا مدل چیزی از خودش نسازد.

import { q, q1 } from "../db";
import {
  mileageToWords,
  normalizeFa,
  normalizePhone,
  phoneToWords,
  timeToWords,
  toFaDigits,
  tomanToWords,
} from "../persian";
import { jalaliDate, jalaliYearNow, minutesToHHMM, parseHours, tehranParts, tehranToDate } from "../calendar";
import { getShop } from "../settings";
import { resolveCarQuery } from "../cars/names";
import type { ToolSpec } from "../providers/llm";
import type { Channel } from "../labels";
import { carFact, carFactFromCode, gate } from "./confirm";
import { missingSpecFields, specForAgent, specsForCars } from "../specs";
import { compareFacts, rankCars, type Need as SuggestNeed } from "./suggest";

export type ToolContext = {
  callId: string;
  channel: Channel;
  callerNumber: string | null;
  /** مشتری همین درخواست را تأیید کرده (اجرای خودکار بعد از «بله») */
  confirmed?: boolean;
  /** پیام این نوبت با گفتار آمده (پیام صوتی در گفت‌وگوی متنی هم) */
  spoken?: boolean;
};

type Args = Record<string, unknown>;
type ToolResult = Record<string, unknown>;

type Tool = ToolSpec & { run: (args: Args, ctx: ToolContext) => Promise<ToolResult> };

// ---------- کمک‌تابع‌ها ----------

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  const s = String(v).trim();
  return s ? s : undefined;
}

/** عدد را از ورودی مدل می‌خواند (عدد، رشته با ارقام فارسی یا کاما) */
function num(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  const n = Number(normalizeFa(String(v)).replace(/[,٬\s]/g, ""));
  return Number.isFinite(n) ? n : undefined;
}

function bool(v: unknown): boolean | undefined {
  if (v == null) return undefined;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase();
  if (["true", "1", "yes", "بله"].includes(s)) return true;
  if (["false", "0", "no", "خیر"].includes(s)) return false;
  return undefined;
}

type CarRow = {
  id: number;
  code: string;
  brand: string;
  model: string;
  trim: string | null;
  year: number | null;
  color: string | null;
  mileage_km: number | null;
  gearbox: string | null;
  fuel: string | null;
  body_type: string | null;
  condition: string | null;
  body_status: string | null;
  price_toman: number | null;
  negotiable: boolean;
  installment: boolean;
  status: string;
  description: string | null;
};

function carTitle(c: CarRow): string {
  return [c.brand, c.model, c.trim].filter(Boolean).join(" ");
}

/** خلاصه‌ی خودرو برای مدل: متن‌های آماده‌ی گفتن کنار داده‌ی خام */
function carForAgent(c: CarRow, detailed = false) {
  return {
    code: c.code,
    title: carTitle(c),
    year: c.year,
    color: c.color,
    mileage_text: mileageToWords(c.mileage_km),
    gearbox: c.gearbox,
    fuel: c.fuel,
    body_type: c.body_type,
    condition: c.condition,
    body_status: c.body_status,
    price_toman: c.price_toman,
    price_text: tomanToWords(c.price_toman),
    negotiable: c.negotiable,
    installment: c.installment,
    status: c.status === "reserved" ? "رزرو شده" : "موجود",
    ...(detailed ? { description: c.description } : {}),
  };
}

async function updateCallState(callId: string, patch: Record<string, unknown>) {
  await q(`UPDATE calls SET state = state || $2::jsonb, last_activity_at = now() WHERE id = $1`, [
    callId,
    JSON.stringify(patch),
  ]);
}

/** شماره‌ای که مدل داده (اگر نامعتبر بود، خطا) */
function phoneArg(args: Args): { phone: string | null; error?: string } {
  const raw = str(args.phone);
  if (!raw) return { phone: null };
  const phone = normalizePhone(raw);
  return phone ? { phone } : { phone: null, error: "شماره معتبر نیست؛ دوباره و رقم به رقم بپرس" };
}

/** شماره‌ای که بدون پرسیدن داریم: شماره‌ی خود تماس یا شماره‌ی مشتری وصل‌شده */
async function knownPhone(ctx: ToolContext): Promise<string | null> {
  const r = await q1<{ caller_number: string | null; phone: string | null }>(
    "SELECT c.caller_number, cu.phone FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id WHERE c.id = $1",
    [ctx.callId],
  );
  return normalizePhone(r?.caller_number) ?? r?.phone ?? null;
}

/** مشتری را بر اساس شماره پیدا یا ایجاد می‌کند و به تماس وصل می‌کند */
async function ensureCustomer(
  ctx: ToolContext,
  name?: string,
  phoneRaw?: string,
): Promise<{ id: number | null; phone: string | null; error?: string }> {
  let phone: string | null = null;
  if (phoneRaw) {
    phone = normalizePhone(phoneRaw);
    if (!phone) return { id: null, phone: null, error: "شماره معتبر نیست؛ دوباره و رقم به رقم بپرس" };
  }
  const call = await q1<{ customer_id: number | null; caller_number: string | null }>(
    "SELECT customer_id, caller_number FROM calls WHERE id = $1",
    [ctx.callId],
  );
  if (!phone && call?.caller_number) phone = normalizePhone(call.caller_number);

  let customerId = call?.customer_id ?? null;
  // شماره‌ای که قبلاً در همین تماس ثبت شده
  if (!phone && customerId) {
    const known = await q1<{ phone: string | null }>("SELECT phone FROM customers WHERE id = $1", [customerId]);
    phone = known?.phone ?? null;
  }
  // مشتری اول اسمش را گفته (رکورد بدون شماره) و حالا شماره داد: همان رکورد شماره می‌گیرد،
  // یا اگر این شماره مشتری قدیمی است، رکورد بی‌شماره در او ادغام می‌شود (دو مشتری برای یک نفر نماند)
  let attached = false;
  if (phone && customerId) {
    const anon = await q1<{ id: number; name: string | null }>("SELECT id, name FROM customers WHERE id = $1 AND phone IS NULL", [customerId]);
    if (anon) {
      const owner = await q1<{ id: number }>("SELECT id FROM customers WHERE phone = $1", [phone]);
      if (!owner) {
        await q("UPDATE customers SET phone = $2, name = COALESCE($3, name), last_contact_at = now() WHERE id = $1", [anon.id, phone, name ?? null]);
        attached = true;
      } else {
        await mergeCustomer(anon.id, owner.id);
        name ??= anon.name ?? undefined;
        customerId = owner.id;
      }
    }
  }
  if (phone && !attached) {
    const row = await q1<{ id: number }>(
      `INSERT INTO customers (phone, name, source) VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE
         SET name = COALESCE(EXCLUDED.name, customers.name), last_contact_at = now(),
             source = COALESCE(customers.source, EXCLUDED.source),
             -- مشتری‌ای که منصرف شده بود و دوباره آمده، دوباره در پیگیری قرار می‌گیرد
             stage = CASE WHEN customers.stage = 'lost' THEN 'new' ELSE customers.stage END,
             stage_updated_at = CASE WHEN customers.stage = 'lost' THEN now() ELSE customers.stage_updated_at END
       RETURNING id`,
      [phone, name ?? null, await callSource(ctx.callId)],
    );
    customerId = row?.id ?? customerId;
  } else if (customerId && name) {
    await q("UPDATE customers SET name = $2, last_contact_at = now() WHERE id = $1", [customerId, name]);
  } else if (!customerId && name) {
    const row = await q1<{ id: number }>("INSERT INTO customers (name, source) VALUES ($1, $2) RETURNING id", [
      name,
      await callSource(ctx.callId),
    ]);
    customerId = row?.id ?? null;
  }
  if (customerId) {
    await q("UPDATE calls SET customer_id = $2 WHERE id = $1", [ctx.callId, customerId]);
    // درخواست‌های قبلی همین تماس را هم به این مشتری وصل کن
    for (const table of ["car_requests", "appointments", "sell_requests", "callback_requests"]) {
      await q(`UPDATE ${table} SET customer_id = $2 WHERE call_id = $1 AND customer_id IS NULL`, [
        ctx.callId,
        customerId,
      ]);
    }
  }
  return { id: customerId, phone };
}

/** همه‌ی سوابق یک مشتری (بی‌شماره) به مشتری دیگر منتقل و رکورد خالی حذف می‌شود */
async function mergeCustomer(from: number, to: number) {
  for (const table of ["calls", "car_requests", "appointments", "sell_requests", "callback_requests", "followups"]) {
    await q(`UPDATE ${table} SET customer_id = $2 WHERE customer_id = $1`, [from, to]);
  }
  await q("DELETE FROM customers WHERE id = $1 AND phone IS NULL", [from]);
}

/** منبع مشتری برای گزارش فروش: source لینک، یا «phone» برای تماس تلفنی */
async function callSource(callId: string): Promise<string | null> {
  const r = await q1<{ source: string | null; channel: string }>("SELECT source, channel FROM calls WHERE id = $1", [callId]);
  return r?.source ?? (r?.channel === "phone" ? "phone" : r?.channel === "web" ? "website" : null);
}

type Need = {
  budget_min: number | null;
  budget_max: number | null;
  brand: string | null;
  model: string | null;
  body_type: string | null;
  condition: string | null;
  gearbox: string | null;
  year_min: number | null;
  payment_method: string | null;
  usage: string | null;
  notes: string | null;
};

function needFromArgs(args: Args): Need {
  return {
    budget_min: num(args.budget_min) ?? null,
    budget_max: num(args.budget_max) ?? null,
    brand: str(args.brand) ?? null,
    model: str(args.model) ?? null,
    body_type: str(args.body_type) ?? null,
    condition: str(args.condition) ?? null,
    gearbox: str(args.gearbox) ?? null,
    year_min: num(args.year_min) ?? null,
    payment_method: str(args.payment_method) ?? null,
    usage: str(args.usage) ?? null,
    notes: str(args.notes) ?? null,
  };
}

/** نیاز مشتری را برای این تماس ثبت یا به‌روز می‌کند (یک درخواست خرید برای هر تماس) */
async function upsertNeed(ctx: ToolContext, customerId: number | null, need: Need): Promise<boolean> {
  if (!Object.values(need).some((v) => v != null)) return false;
  const existing = await q1<{ id: number }>("SELECT id FROM car_requests WHERE call_id = $1", [ctx.callId]);
  if (existing) {
    await q(
      `UPDATE car_requests SET
         budget_min = COALESCE($2, budget_min), budget_max = COALESCE($3, budget_max),
         brand = COALESCE($4, brand), model = COALESCE($5, model), body_type = COALESCE($6, body_type),
         condition = COALESCE($7, condition), gearbox = COALESCE($8, gearbox), year_min = COALESCE($9, year_min),
         payment_method = COALESCE($10, payment_method), usage = COALESCE($11, usage),
         notes = COALESCE($12, notes), customer_id = COALESCE(customer_id, $13), updated_at = now()
       WHERE id = $1`,
      [existing.id, ...Object.values(need), customerId],
    );
  } else {
    const call = await q1<{ customer_id: number | null }>("SELECT customer_id FROM calls WHERE id = $1", [ctx.callId]);
    await q(
      `INSERT INTO car_requests (call_id, customer_id, budget_min, budget_max, brand, model, body_type,
         condition, gearbox, year_min, payment_method, usage, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [ctx.callId, customerId ?? call?.customer_id ?? null, ...Object.values(need)],
    );
  }
  return true;
}

// ---------- ابزارها ----------

const searchCars: Tool = {
  name: "search_cars",
  description:
    "جستجوی خودروهای موجود در نمایشگاه. قبل از معرفی هر خودرو یا گفتن هر قیمتی این ابزار را صدا بزن. بودجه را به عدد کامل تومان بده.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "برند یا مدل، مثل «پژو ۲۰۷» یا «تارا» یا «تویوتا»" },
      budget_min: { type: "number", description: "حداقل بودجه به تومان، مثلاً 700000000" },
      budget_max: { type: "number", description: "حداکثر بودجه به تومان، مثلاً 1000000000" },
      body_type: { type: "string", description: "سدان، هاچبک، شاسی‌بلند، کراس‌اوور یا وانت" },
      gearbox: { type: "string", description: "دنده‌ای یا اتوماتیک" },
      fuel: { type: "string", description: "بنزینی، دوگانه‌سوز، هیبرید، برقی، دیزل" },
      condition: { type: "string", description: "صفر یا کارکرده" },
      year_min: { type: "number", description: "حداقل سال ساخت" },
      year_max: { type: "number", description: "حداکثر سال ساخت" },
      max_mileage: { type: "number", description: "حداکثر کارکرد به کیلومتر" },
      installment: { type: "boolean", description: "فقط خودروهایی که فروش اقساطی دارند" },
    },
    additionalProperties: false,
  },
  async run(args, ctx) {
    const where: string[] = ["status IN ('available', 'reserved')"];
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };

    // «دویست و شیش» / «طیبا» → «پژو ۲۰۶» / «تیبا»
    const rawQuery = str(args.query);
    const query = rawQuery ? await resolveCarQuery(rawQuery) : undefined;
    const words = query ? normalizeFa(query).split(" ").filter((w) => w.length > 0) : [];
    for (const w of words) where.push(`search_text LIKE ${p(`%${w}%`)}`);

    const budgetMin = num(args.budget_min);
    const budgetMax = num(args.budget_max);
    if (budgetMin) where.push(`price_toman >= ${p(Math.floor(budgetMin * 0.95))}`);
    if (budgetMax) where.push(`price_toman <= ${p(Math.ceil(budgetMax * 1.05))}`);

    for (const field of ["body_type", "gearbox", "fuel", "condition"] as const) {
      const v = str(args[field]);
      if (v) where.push(`normalize_fa(${field}) LIKE ${p(`%${normalizeFa(v)}%`)}`);
    }
    const yearMin = num(args.year_min);
    const yearMax = num(args.year_max);
    if (yearMin) where.push(`year >= ${p(yearMin)}`);
    if (yearMax) where.push(`year <= ${p(yearMax)}`);
    const maxMileage = num(args.max_mileage);
    if (maxMileage != null) where.push(`COALESCE(mileage_km, 0) <= ${p(maxMileage)}`);
    if (bool(args.installment)) where.push("installment = true");

    // با بودجه: گران‌ترین گزینه‌های داخل بودجه اول؛ بدون بودجه: ارزان‌ترها اول
    const order = budgetMax ? "price_toman DESC NULLS LAST" : "price_toman ASC NULLS LAST";
    let cars = await q<CarRow>(`SELECT * FROM cars WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 5`, params);

    // اگر با کلمات دقیق چیزی پیدا نشد، جستجوی تقریبی روی نام
    let fuzzy = false;
    if (!cars.length && query) {
      const rest = where.filter((w) => !w.startsWith("search_text LIKE"));
      const restParams = params.slice(words.length);
      // شماره‌ی پارامترها را بعد از حذف شرط‌های کلمه‌ای دوباره تنظیم کن
      const renumbered = rest.map((w) => w.replace(/\$(\d+)/g, (_, n) => `$${Number(n) - words.length}`));
      restParams.push(normalizeFa(query));
      const qi = restParams.length;
      cars = await q<CarRow>(
        `SELECT * FROM cars WHERE ${renumbered.join(" AND ")}
           AND word_similarity($${qi}, search_text) > 0.35
         ORDER BY word_similarity($${qi}, search_text) DESC LIMIT 5`,
        restParams,
      );
      fuzzy = cars.length > 0;
    }

    const result: ToolResult = {
      count: cars.length,
      cars: cars.map((c) => carForAgent(c)),
    };
    if (fuzzy) result.note = "نتیجه‌ی دقیق پیدا نشد؛ این‌ها نزدیک‌ترین نام‌ها هستند.";

    // مدل خواسته‌شده موجود نیست: خودروهای مشابه (هم‌کلاس و هم‌قیمت با همین مدل در فروش‌های قبلی)
    if (!cars.length && query) {
      const similar = await similarCars(words, budgetMax);
      result.requested_not_in_stock = query;
      result.similar_cars = similar.map((c) => carForAgent(c));
      result.hint = similar.length
        ? `«${query}» الان موجود نیست. صادقانه بگو، بعد بگو چند گزینه‌ی مشابه داریم و similar_cars را معرفی کن (هم‌کلاس یا هم‌قیمت). بپرس برای چه کاری می‌خواهد تا بهترینش را بگویی، و پیشنهاد بده درخواست همین مدل ثبت شود تا با رسیدنش خبرش کنیم.`
        : `«${query}» الان موجود نیست. صادقانه بگو، بعد کاربرد و بودجه‌اش را بپرس تا با suggest_cars گزینه‌ی مشابه پیشنهاد بدهی، و پیشنهاد بده درخواست همین مدل ثبت شود تا با رسیدنش خبرش کنیم.`;
    }

    // اگر در بودجه چیزی نبود، نزدیک‌ترین گزینه‌ها بالا و پایین بودجه
    if (!cars.length && budgetMax && !(result.similar_cars as unknown[] | undefined)?.length) {
      const above = await q<CarRow>(
        `SELECT * FROM cars WHERE status = 'available' AND price_toman > $1 ORDER BY price_toman ASC LIMIT 2`,
        [budgetMax],
      );
      const below = await q<CarRow>(
        `SELECT * FROM cars WHERE status = 'available' AND price_toman <= $1 ORDER BY price_toman DESC LIMIT 2`,
        [budgetMax],
      );
      result.alternatives_above_budget = above.map((c) => carForAgent(c));
      result.alternatives_within_budget_other_types = below.map((c) => carForAgent(c));
      result.hint =
        "در این بودجه با این مشخصات خودرویی نداریم. صادقانه بگو، نزدیک‌ترین گزینه‌ها را پیشنهاد بده و بپرس آیا درخواستش ثبت شود تا با رسیدن خودروی مناسب خبرش کنیم.";
    }

    // جستجوی مشتری همان نیاز اوست؛ به عنوان درخواست خرید ثبت می‌شود تا فروشنده پیگیری کند
    if (budgetMin || budgetMax || query || args.body_type || args.gearbox || args.condition) {
      await upsertNeed(ctx, null, {
        ...needFromArgs({}),
        budget_min: budgetMin ?? null,
        budget_max: budgetMax ?? null,
        brand: query ?? null,
        body_type: str(args.body_type) ?? null,
        gearbox: str(args.gearbox) ?? null,
        condition: str(args.condition) ?? null,
        year_min: yearMin ?? null,
      });
    }

    await updateCallState(ctx.callId, {
      last_search: Object.fromEntries(Object.entries(args).filter(([, v]) => v != null && v !== "")),
      last_results: (cars.length ? cars : ((result.similar_cars as { code: string }[] | undefined) ?? [])).map((c) => c.code),
    });
    return result;
  },
};

/**
 * خودروهای موجود شبیه مدلی که موجود نیست: نوع بدنه و قیمت همان مدل از خودروهای فروخته‌شده یا پنهان
 * (اگر سابقه‌ای نبود و بودجه معلوم بود، فقط بر اساس بودجه)
 */
async function similarCars(words: string[], budgetMax: number | undefined): Promise<CarRow[]> {
  if (!words.length) return [];
  const like = words.map((_, i) => `search_text LIKE $${i + 1}`).join(" AND ");
  const ref = await q1<{ body_type: string | null; price: number | null; n: number }>(
    `SELECT mode() WITHIN GROUP (ORDER BY body_type) AS body_type,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY price_toman) AS price,
            count(*)::int AS n
       FROM cars WHERE status IN ('sold', 'hidden') AND ${like}`,
    words.map((w) => `%${w}%`),
  );
  const body = ref?.n ? ref.body_type : null;
  const price = ref?.n && ref.price ? Math.round(Number(ref.price)) : null;
  if (!body && !price && !budgetMax) return [];
  const find = (bodyType: string | null) =>
    q<CarRow>(
      `SELECT * FROM cars
        WHERE status = 'available'
          AND ($1::text IS NULL OR normalize_fa(coalesce(body_type, '')) = normalize_fa($1))
          AND ($2::bigint IS NULL OR price_toman BETWEEN $2 * 0.7 AND $2 * 1.3)
          AND ($3::bigint IS NULL OR price_toman <= $3 * 1.05)
        ORDER BY abs(coalesce(price_toman, 0) - coalesce($2::bigint, $3::bigint, 0)), price_toman DESC NULLS LAST
        LIMIT 3`,
      [bodyType, price, budgetMax ?? null],
    );
  const same = await find(body);
  // هم‌کلاس در این بازه‌ی قیمت نبود: فقط هم‌قیمت
  return same.length || !body || (!price && !budgetMax) ? same : find(null);
}

const getCarDetails: Tool = {
  name: "get_car_details",
  description: "جزئیات کامل یک خودرو با کد آن (کد را از نتیجه‌ی search_cars بردار).",
  parameters: {
    type: "object",
    properties: { code: { type: "string", description: "کد خودرو" } },
    required: ["code"],
    additionalProperties: false,
  },
  async run(args) {
    const code = str(args.code);
    if (!code) return { error: "کد خودرو لازم است" };
    const car = await q1<CarRow>("SELECT * FROM cars WHERE lower(code) = lower($1)", [code]);
    if (!car) return { error: "خودرویی با این کد پیدا نشد" };
    if (car.status === "sold" || car.status === "hidden") return { error: "این خودرو دیگر موجود نیست" };
    const spec = (await specsForCars([car])).get(car.id);
    const missing = missingSpecFields(spec);
    return {
      car: { ...carForAgent(car, true), specs: specForAgent(spec) },
      ...(missing.length ? { not_recorded: missing, hint: "برای مواردی که در not_recorded است حدس نزن؛ بگو کارشناس فروش اطلاعات دقیقش را می‌دهد." } : {}),
    };
  },
};

const saveCustomerInfo: Tool = {
  name: "save_customer_info",
  description:
    "ثبت نام، شماره‌ی موبایل و نیاز مشتری (بودجه و مشخصات خودروی مورد نظر). هر وقت اطلاعات تازه‌ای از مشتری گرفتی صدا بزن. اگر خودروی مورد نظر موجود نبود، با این ابزار درخواستش ثبت می‌شود تا بعداً خبرش کنیم.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "نام مشتری" },
      phone: { type: "string", description: "شماره‌ی موبایل، مثل 09121234567" },
      budget_min: { type: "number", description: "حداقل بودجه به تومان" },
      budget_max: { type: "number", description: "حداکثر بودجه به تومان" },
      brand: { type: "string" },
      model: { type: "string" },
      body_type: { type: "string" },
      condition: { type: "string", description: "صفر یا کارکرده" },
      gearbox: { type: "string" },
      year_min: { type: "number" },
      payment_method: { type: "string", description: "نقدی، اقساطی یا معاوضه" },
      usage: { type: "string", description: "کاربرد: شهری، خانوادگی، سفر، کار، تاکسی اینترنتی ..." },
      notes: { type: "string", description: "توضیحات دیگر" },
      notify_when_available: {
        type: "boolean",
        description: "true اگر مشتری خواست با رسیدن خودروی مناسب خبرش کنیم",
      },
    },
    additionalProperties: false,
  },
  async run(args, ctx) {
    const p = phoneArg(args);
    if (p.error) return { ok: false, error: p.error };
    const need = needFromArgs(args);
    if (need.brand) need.brand = await resolveCarQuery(need.brand);
    if (need.model) need.model = await resolveCarQuery(need.model);
    const wait = await gate(ctx, "save_customer_info", args, {
      cars: [need.brand || need.model ? await carFact(need.brand, need.model) : null],
      phone: p.phone,
    });
    if (wait) return wait;

    const cust = await ensureCustomer(ctx, str(args.name), str(args.phone));
    if (cust.error) return { ok: false, error: cust.error };
    const hasNeed = await upsertNeed(ctx, cust.id, need);
    if (bool(args.notify_when_available)) {
      await q("UPDATE car_requests SET notes = COALESCE(notes || ' — ', '') || $2 WHERE call_id = $1", [
        ctx.callId,
        "مشتری خواسته با رسیدن خودروی مناسب خبرش کنیم",
      ]);
    }
    await updateCallState(ctx.callId, {
      ...(str(args.name) ? { customer_name: str(args.name) } : {}),
      ...(cust.phone ? { customer_phone: cust.phone } : {}),
      ...(hasNeed ? { need: Object.fromEntries(Object.entries(need).filter(([, v]) => v != null)) } : {}),
    });
    return {
      ok: true,
      phone: cust.phone,
      phone_spoken: cust.phone ? phoneToWords(cust.phone) : null,
      saved_need: hasNeed,
      ...(cust.phone ? {} : { hint: "شماره‌ی موبایل مشتری هنوز ثبت نشده" }),
    };
  },
};

const bookAppointment: Tool = {
  name: "book_appointment",
  description:
    "ثبت وقت بازدید حضوری، تست‌درایو یا کارشناسی خودروی مشتری. تاریخ را به شکل میلادی YYYY-MM-DD از جدول «روزهای پیش رو» و ساعت را HH:mm بده. شماره‌ی موبایل مشتری لازم است.",
  parameters: {
    type: "object",
    properties: {
      date: { type: "string", description: "تاریخ میلادی، مثل 2026-12-13" },
      time: { type: "string", description: "ساعت ۲۴ ساعته، مثل 10:30 یا 16:00" },
      kind: {
        type: "string",
        enum: ["visit", "test_drive", "inspection"],
        description: "visit=بازدید، test_drive=تست‌درایو، inspection=کارشناسی خودروی مشتری",
      },
      car_code: { type: "string", description: "کد خودروی مورد نظر (اختیاری)" },
      name: { type: "string" },
      phone: { type: "string" },
      notes: { type: "string" },
    },
    required: ["date", "time"],
    additionalProperties: false,
  },
  async run(args, ctx) {
    const shop = await getShop();
    const date = str(args.date) ?? "";
    const time = normalizeFa(str(args.time) ?? "").replace(/^(\d):/, "0$1:");
    const when = tehranToDate(date, time);
    if (!when) return { ok: false, error: "تاریخ یا ساعت نامعتبر است" };
    if (when.getTime() < Date.now() + 15 * 60000) return { ok: false, error: "این زمان گذشته یا خیلی نزدیک است" };
    if (when.getTime() > Date.now() + 30 * 86400000) return { ok: false, error: "فقط تا ۳۰ روز آینده وقت می‌دهیم" };

    const parts = tehranParts(when);
    const hours = parseHours(shop.hours[parts.weekday]);
    const [hh, mm] = time.split(":").map(Number);
    const minutes = hh * 60 + mm;
    const slot = shop.appointmentSlotMinutes || 30;

    const freeSlots = async (): Promise<string[]> => {
      const out: string[] = [];
      if (!hours) return out;
      for (let t = Math.max(hours.open, minutes - 120); t + slot <= hours.close && out.length < 4; t += slot) {
        const d = tehranToDate(date, minutesToHHMM(t));
        if (!d || d.getTime() < Date.now() + 15 * 60000) continue;
        const c = await q1<{ n: number }>(
          "SELECT count(*)::int AS n FROM appointments WHERE scheduled_at = $1 AND status IN ('scheduled','confirmed')",
          [d],
        );
        if ((c?.n ?? 0) < shop.appointmentsPerSlot) out.push(minutesToHHMM(t));
      }
      return out;
    };

    if (!hours) return { ok: false, error: `نمایشگاه ${jalaliDate(when, false)} تعطیل است؛ روز دیگری پیشنهاد بده` };
    if (minutes < hours.open || minutes + slot > hours.close) {
      return {
        ok: false,
        error: `این ساعت خارج از ساعت کاری است. ساعت کاری آن روز ${toFaDigits(shop.hours[parts.weekday])} است`,
        free_times: await freeSlots(),
      };
    }
    const taken = await q1<{ n: number }>(
      "SELECT count(*)::int AS n FROM appointments WHERE scheduled_at = $1 AND status IN ('scheduled','confirmed')",
      [when],
    );
    if ((taken?.n ?? 0) >= shop.appointmentsPerSlot) {
      return { ok: false, error: "این ساعت پر است", free_times: await freeSlots() };
    }

    const p = phoneArg(args);
    if (p.error) return { ok: false, error: p.error };
    if (!p.phone && !(await knownPhone(ctx))) return { ok: false, error: "برای ثبت وقت، اول شماره‌ی موبایل مشتری را بگیر" };
    const wait = await gate(ctx, "book_appointment", { ...args, time }, {
      cars: [await carFactFromCode(str(args.car_code))],
      phone: p.phone,
      when: `${date} ${time}`,
    });
    if (wait) return wait;

    const cust = await ensureCustomer(ctx, str(args.name), str(args.phone));
    if (cust.error) return { ok: false, error: cust.error };
    if (!cust.phone) return { ok: false, error: "برای ثبت وقت، اول شماره‌ی موبایل مشتری را بگیر" };

    let carId: number | null = null;
    const carCode = str(args.car_code);
    if (carCode) {
      const car = await q1<{ id: number }>("SELECT id FROM cars WHERE lower(code) = lower($1)", [carCode]);
      carId = car?.id ?? null;
    }
    const kind = ["visit", "test_drive", "inspection"].includes(String(args.kind)) ? String(args.kind) : "visit";
    const row = await q1<{ id: number }>(
      `INSERT INTO appointments (customer_id, call_id, car_id, kind, scheduled_at, notes)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [cust.id, ctx.callId, carId, kind, when, str(args.notes) ?? null],
    );
    await q(
      `UPDATE customers SET stage = 'visit_booked', stage_updated_at = now() WHERE id = $1 AND stage IN ('new', 'contacted')`,
      [cust.id],
    );
    const whenText = `${jalaliDate(when, false)} ساعت ${timeToWords(time)}`;
    await updateCallState(ctx.callId, { appointment: { id: row?.id, when: when.toISOString(), kind, when_text: whenText } });
    return {
      ok: true,
      appointment_id: row?.id,
      when_text: whenText,
      address: shop.address,
      hint: "وقت را با when_text تأیید کن و آدرس را بگو. بگو پیامک تأیید هم ارسال می‌شود و همکار فروش خودرو را برایش آماده می‌کند.",
    };
  },
};

const requestCallback: Tool = {
  name: "request_callback",
  description:
    "ثبت درخواست تماس فروشنده یا مدیر: وقتی مشتری خواست با انسان صحبت کند، شکایت داشت، یا سؤالی داشت که جوابش را نداری.",
  parameters: {
    type: "object",
    properties: {
      reason: { type: "string", description: "دلیل یا موضوع، کوتاه" },
      priority: { type: "string", enum: ["normal", "urgent"] },
      preferred_time: { type: "string", description: "زمان مناسب برای تماس، به زبان مشتری" },
      name: { type: "string" },
      phone: { type: "string" },
    },
    required: ["reason"],
    additionalProperties: false,
  },
  async run(args, ctx) {
    const p = phoneArg(args);
    if (p.error) return { ok: false, error: p.error };
    if (!p.phone && !(await knownPhone(ctx))) return { ok: false, error: "برای تماس فروشنده، اول شماره‌ی موبایل مشتری را بگیر" };
    const wait = await gate(ctx, "request_callback", args, { phone: p.phone });
    if (wait) return wait;

    const cust = await ensureCustomer(ctx, str(args.name), str(args.phone));
    if (cust.error) return { ok: false, error: cust.error };
    if (!cust.phone) return { ok: false, error: "برای تماس فروشنده، اول شماره‌ی موبایل مشتری را بگیر" };
    const priority = args.priority === "urgent" ? "urgent" : "normal";
    await q(
      `INSERT INTO callback_requests (customer_id, call_id, reason, priority, preferred_time) VALUES ($1, $2, $3, $4, $5)`,
      [cust.id, ctx.callId, str(args.reason) ?? "", priority, str(args.preferred_time) ?? null],
    );
    await updateCallState(ctx.callId, { callback_requested: true });
    return { ok: true, hint: "بگو درخواست ثبت شد و همکاران فروش به‌زودی تماس می‌گیرند." };
  },
};

const registerSellRequest: Tool = {
  name: "register_sell_request",
  description: "ثبت درخواست فروش یا معاوضه‌ی خودروی خود مشتری با مشخصات آن.",
  parameters: {
    type: "object",
    properties: {
      brand: { type: "string" },
      model: { type: "string" },
      year: { type: "number" },
      mileage_km: { type: "number" },
      color: { type: "string" },
      condition_notes: { type: "string", description: "وضعیت بدنه و فنی به زبان مشتری" },
      asking_price: { type: "number", description: "قیمت مدنظر مشتری به تومان" },
      trade_in: { type: "boolean", description: "true اگر می‌خواهد با خودروی نمایشگاه معاوضه کند" },
      name: { type: "string" },
      phone: { type: "string" },
    },
    required: ["brand", "model"],
    additionalProperties: false,
  },
  async run(args, ctx) {
    const p = phoneArg(args);
    if (p.error) return { ok: false, error: p.error };
    const wait = await gate(ctx, "register_sell_request", args, {
      cars: [await carFact(str(args.brand), str(args.model))],
      phone: p.phone,
    });
    if (wait) return wait;

    const cust = await ensureCustomer(ctx, str(args.name), str(args.phone));
    if (cust.error) return { ok: false, error: cust.error };
    const row = await q1<{ id: number }>(
      `INSERT INTO sell_requests (customer_id, call_id, brand, model, year, mileage_km, color, condition_notes, asking_price, trade_in)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        cust.id,
        ctx.callId,
        str(args.brand),
        str(args.model),
        num(args.year) ?? null,
        num(args.mileage_km) ?? null,
        str(args.color) ?? null,
        str(args.condition_notes) ?? null,
        num(args.asking_price) ?? null,
        bool(args.trade_in) ?? false,
      ],
    );
    await updateCallState(ctx.callId, { sell_request_id: row?.id });
    return {
      ok: true,
      hint: cust.phone
        ? "بگو مشخصات ثبت شد و پیشنهاد بده برای کارشناسی حضوری وقت بگذارید (book_appointment با kind=inspection)."
        : "مشخصات ثبت شد ولی شماره‌ی موبایل مشتری را هنوز نداری؛ بگیر و با save_customer_info ثبت کن.",
    };
  },
};

const suggestCars: Tool = {
  name: "suggest_cars",
  description:
    "پیشنهاد دو یا سه خودروی مناسب از موجودی واقعی بر اساس بودجه، کاربرد و سلیقه‌ی مشتری، با دلیل هر پیشنهاد. وقتی مشتری نیازش را گفته ولی مدل مشخصی نخواسته (مثلاً «برای خانواده تا یک و نیم میلیارد چی پیشنهاد می‌دین؟») از این ابزار استفاده کن.",
  parameters: {
    type: "object",
    properties: {
      budget_min: { type: "number", description: "حداقل بودجه به تومان" },
      budget_max: { type: "number", description: "حداکثر بودجه به تومان، مثلاً 1500000000" },
      usage: { type: "string", description: "کاربرد به زبان مشتری: شهری، خانوادگی، سفر، کار، تاکسی اینترنتی، اولین خودرو" },
      priorities: { type: "string", description: "اولویت‌ها و سلیقه: کم‌مصرف، نگهداری ارزان، نقدشوندگی، راحتی و امکانات، ایمنی، جادار، صفر یا کم‌کارکرد" },
      body_type: { type: "string", description: "فقط اگر مشتری صریح گفت: سدان، هاچبک، شاسی‌بلند، کراس‌اوور، وانت" },
      gearbox: { type: "string", description: "فقط اگر مشتری صریح گفت: دنده‌ای یا اتوماتیک" },
      condition: { type: "string", description: "فقط اگر مشتری صریح گفت: صفر یا کارکرده" },
      fuel: { type: "string", description: "فقط اگر مشتری صریح گفت: بنزینی، دوگانه‌سوز، هیبرید، برقی" },
      brand: { type: "string", description: "برند یا مدل دلخواه، اگر گفت" },
      color: { type: "string", description: "رنگ دلخواه، اگر گفت" },
      payment_method: { type: "string", description: "نقدی، اقساطی یا معاوضه" },
      year_min: { type: "number" },
      max_mileage: { type: "number" },
    },
    additionalProperties: false,
  },
  async run(args, ctx) {
    const where: string[] = ["status IN ('available', 'reserved')", "price_toman IS NOT NULL"];
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };
    const budgetMin = num(args.budget_min);
    const budgetMax = num(args.budget_max);
    if (budgetMin) where.push(`price_toman >= ${p(Math.floor(budgetMin * 0.9))}`);
    if (budgetMax) where.push(`price_toman <= ${p(Math.ceil(budgetMax * 1.05))}`);
    for (const field of ["body_type", "gearbox", "fuel", "condition"] as const) {
      const v = str(args[field]);
      if (v) where.push(`normalize_fa(${field}) LIKE ${p(`%${normalizeFa(v)}%`)}`);
    }
    const brand = str(args.brand) ? await resolveCarQuery(str(args.brand)!) : undefined;
    if (brand) for (const w of normalizeFa(brand).split(" ").filter(Boolean)) where.push(`search_text LIKE ${p(`%${w}%`)}`);
    const yearMin = num(args.year_min);
    if (yearMin) where.push(`year >= ${p(yearMin)}`);
    const maxMileage = num(args.max_mileage);
    if (maxMileage != null) where.push(`COALESCE(mileage_km, 0) <= ${p(maxMileage)}`);

    const candidates = await q<CarRow>(`SELECT * FROM cars WHERE ${where.join(" AND ")} ORDER BY price_toman DESC LIMIT 300`, params);
    const specs = await specsForCars(candidates);
    const need: SuggestNeed = {
      budget_min: budgetMin,
      budget_max: budgetMax,
      usage: str(args.usage),
      priorities: str(args.priorities),
      color: str(args.color),
      payment_method: str(args.payment_method),
    };
    const nowJalali = jalaliYearNow();
    const ranked = rankCars(candidates, specs, need, nowJalali, 3);

    // نیاز مشتری به عنوان درخواست خرید برای پیگیری فروشنده
    await upsertNeed(ctx, null, {
      ...needFromArgs({}),
      budget_min: budgetMin ?? null,
      budget_max: budgetMax ?? null,
      brand: brand ?? null,
      body_type: str(args.body_type) ?? null,
      gearbox: str(args.gearbox) ?? null,
      condition: str(args.condition) ?? null,
      payment_method: str(args.payment_method) ?? null,
      usage: [str(args.usage), str(args.priorities)].filter(Boolean).join("، ") || null,
      year_min: yearMin ?? null,
    });
    await updateCallState(ctx.callId, {
      last_search: Object.fromEntries(Object.entries(args).filter(([, v]) => v != null && v !== "")),
      last_results: ranked.map((r) => r.car.code),
    });

    const result: ToolResult = {
      count: ranked.length,
      suggestions: ranked.map((r) => ({
        ...carForAgent(r.car),
        why: r.reasons,
        specs: specForAgent(specs.get(r.car.id)),
      })),
      hint:
        ranked.length >= 2
          ? "این‌ها را به ترتیب معرفی کن: نام، سال، کارکرد، قیمت و یکی دو دلیل از why (فقط همین دلیل‌ها؛ چیزی اضافه نکن). بعد بپرس کدام را بیشتر می‌پسندد یا مقایسه می‌خواهد، و دعوت به بازدید یا تست‌درایو کن."
          : "",
    };
    if (ranked.length < 2) {
      const alt = budgetMax
        ? await q<CarRow>(
            `SELECT * FROM cars WHERE status = 'available' AND price_toman > $1 ORDER BY price_toman ASC LIMIT 2`,
            [budgetMax],
          )
        : [];
      result.alternatives_above_budget = alt.map((c) => carForAgent(c));
      result.hint =
        (ranked.length ? "فقط همین یک گزینه با این شرایط هست. " : "با این شرایط خودرویی در موجودی نیست. ") +
        "صادقانه بگو، اگر گزینه‌ی بالاتر از بودجه هست کوتاه بگو، و پیشنهاد بده درخواستش ثبت شود تا با رسیدن خودروی مناسب خبرش کنیم یا کارشناس فروش با او تماس بگیرد.";
    }
    return result;
  },
};

const compareCars: Tool = {
  name: "compare_cars",
  description:
    "مقایسه‌ی دو یا سه خودروی موجود از نظر قیمت، سال، کارکرد، امکانات، مصرف سوخت، هزینه‌ی نگهداری، قطعات و نقدشوندگی. کد خودروها را از نتیجه‌ی search_cars یا suggest_cars بده؛ اگر ندادی، آخرین پیشنهادها مقایسه می‌شوند.",
  parameters: {
    type: "object",
    properties: {
      codes: { type: "array", items: { type: "string" }, description: "کد دو یا سه خودرو" },
    },
    additionalProperties: false,
  },
  async run(args, ctx) {
    let codes = (Array.isArray(args.codes) ? args.codes : typeof args.codes === "string" ? String(args.codes).split(/[,،\s]+/) : [])
      .map((c) => String(c).trim())
      .filter(Boolean);
    if (codes.length < 2) {
      const st = await q1<{ state: Record<string, unknown> }>("SELECT state FROM calls WHERE id = $1", [ctx.callId]);
      const last = Array.isArray(st?.state?.last_results) ? (st!.state.last_results as string[]) : [];
      codes = [...new Set([...codes, ...last])];
    }
    codes = codes.slice(0, 3);
    if (codes.length < 2) return { error: "برای مقایسه دست‌کم دو خودرو لازم است؛ اول با search_cars یا suggest_cars گزینه‌ها را پیدا کن" };
    const cars = await q<CarRow>(
      `SELECT * FROM cars WHERE lower(code) = ANY($1::text[]) AND status IN ('available', 'reserved')`,
      [codes.map((c) => c.toLowerCase())],
    );
    if (cars.length < 2) return { error: "این خودروها در موجودی نیستند؛ دوباره جستجو کن" };
    const specs = await specsForCars(cars);
    const missing = cars
      .map((c) => ({ title: carTitle(c), fields: missingSpecFields(specs.get(c.id)) }))
      .filter((m) => m.fields.length);
    return {
      cars: cars.map((c) => ({ ...carForAgent(c), specs: specForAgent(specs.get(c.id)) })),
      differences: compareFacts(cars, specs),
      ...(missing.length ? { not_recorded: missing } : {}),
      hint:
        "فقط با همین داده‌ها مقایسه کن و چیزی از خودت اضافه نکن. ارزش خرید را با قیمت، سال، کارکرد، نگهداری و نقدشوندگی و با توجه به نیاز همین مشتری توضیح بده. " +
        (missing.length ? "برای مواردی که در not_recorded آمده بگو اطلاعات دقیقش را کارشناس فروش می‌دهد. " : "") +
        (ctx.channel === "chat" ? "کوتاه بنویس (حداکثر چهار جمله). " : "در دو یا سه جمله‌ی کوتاه بگو. ") +
        "آخرش بپرس کدام به نیازش نزدیک‌تر است و دعوت به بازدید یا تست‌درایو کن.",
    };
  },
};

const endCallTool: Tool = {
  name: "end_call",
  description: "وقتی مشتری خداحافظی کرد و مکالمه تمام شد صدا بزن (بعد از گفتن خداحافظی).",
  parameters: { type: "object", properties: {}, additionalProperties: false },
  async run() {
    return { ok: true };
  },
};

export const TOOLS: Tool[] = [
  searchCars,
  suggestCars,
  compareCars,
  getCarDetails,
  saveCustomerInfo,
  bookAppointment,
  requestCallback,
  registerSellRequest,
];

/** در حالت native ابزار پایان تماس هم لازم است (در حالت JSON با end_call در پاسخ) */
export function toolsFor(mode: "native" | "json"): Tool[] {
  return mode === "native" ? [...TOOLS, endCallTool] : TOOLS;
}

export async function runTool(name: string, args: Args, ctx: ToolContext): Promise<ToolResult> {
  const tool = [...TOOLS, endCallTool].find((t) => t.name === name);
  if (!tool) return { error: `ابزار ${name} وجود ندارد` };
  try {
    return await tool.run(args ?? {}, ctx);
  } catch (e) {
    console.error(`tool ${name} failed`, e);
    return { error: "خطای داخلی در اجرای ابزار؛ از مشتری عذرخواهی کن و پیشنهاد بده درخواست تماس ثبت شود" };
  }
}
