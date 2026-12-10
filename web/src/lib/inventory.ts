// خواندن فایل اکسل موجودی، اعتبارسنجی و به‌روزرسانی دیتابیس
// + ساخت قالب اکسل و خروجی گرفتن از موجودی فعلی

import crypto from "node:crypto";
import ExcelJS from "exceljs";
import { cellText, loadWorkbook } from "./excel";
import { ensureSchema, pool, q } from "./db";
import { formatToman, normalizeFa, toEnDigits } from "./persian";
import { getShop } from "./settings";
import { notifyN8n } from "./n8n";
import { invalidateCarVocab } from "./cars/names";
import { addSpecsSheet, importSpecsSheet, isSpecsSheet, specsForExport, type SpecsImport } from "./specs";

type ColKey =
  | "code" | "brand" | "model" | "trim" | "year" | "color" | "mileage_km" | "gearbox" | "fuel"
  | "body_type" | "condition" | "body_status" | "price_toman" | "negotiable" | "installment" | "status" | "description"
  | "aliases";

export const COLUMNS: { key: ColKey; header: string; aliases: string[]; width: number; options?: string[] }[] = [
  { key: "code", header: "کد", aliases: ["کد", "کد خودرو", "شناسه رکورد", "شناسه خودرو", "code", "id"], width: 10 },
  { key: "brand", header: "برند", aliases: ["برند", "شرکت", "سازنده", "خودروساز", "brand", "make"], width: 14 },
  { key: "model", header: "مدل", aliases: ["مدل", "نام خودرو", "خودرو", "model"], width: 16 },
  { key: "trim", header: "تیپ", aliases: ["تیپ", "نسخه", "trim"], width: 16 },
  { key: "year", header: "سال ساخت", aliases: ["سال ساخت", "سال", "year"], width: 10 },
  { key: "color", header: "رنگ", aliases: ["رنگ", "color"], width: 10 },
  { key: "mileage_km", header: "کارکرد (کیلومتر)", aliases: ["کارکرد", "کارکرد (کیلومتر)", "کیلومتر", "mileage", "km"], width: 14 },
  { key: "gearbox", header: "گیربکس", aliases: ["گیربکس", "دنده", "transmission", "gearbox"], width: 11, options: ["دنده‌ای", "اتوماتیک"] },
  { key: "fuel", header: "سوخت", aliases: ["سوخت", "نوع سوخت", "fuel"], width: 11, options: ["بنزینی", "دوگانه‌سوز", "هیبرید", "برقی", "دیزل"] },
  { key: "body_type", header: "نوع بدنه", aliases: ["نوع بدنه", "بدنه", "کلاس", "body", "body type"], width: 12, options: ["سدان", "هاچبک", "شاسی‌بلند", "کراس‌اوور", "وانت", "ون"] },
  { key: "condition", header: "صفر/کارکرده", aliases: ["صفر/کارکرده", "صفر یا کارکرده", "نو/کارکرده", "condition"], width: 12, options: ["صفر", "کارکرده"] },
  { key: "body_status", header: "وضعیت بدنه", aliases: ["وضعیت بدنه", "رنگ شدگی", "بدنه و رنگ", "body status"], width: 16 },
  { key: "price_toman", header: "قیمت (تومان)", aliases: ["قیمت (تومان)", "قیمت", "قیمت تومان", "قیمت به تومان", "price"], width: 18 },
  { key: "negotiable", header: "قابل مذاکره", aliases: ["قابل مذاکره", "توافقی", "negotiable"], width: 11, options: ["بله", "خیر"] },
  { key: "installment", header: "فروش اقساطی", aliases: ["فروش اقساطی", "اقساطی", "اقساط", "installment"], width: 11, options: ["بله", "خیر"] },
  { key: "status", header: "وضعیت", aliases: ["وضعیت", "موجودی", "وضعیت فروش", "status"], width: 12, options: ["موجود", "رزرو", "فروخته‌شده", "مخفی"] },
  { key: "description", header: "توضیحات", aliases: ["توضیحات", "توضیح", "description", "notes"], width: 30 },
  // تلفظ یا نوشتار دیگر نام خودرو، تا دستیار در گفتگو و جستجو بفهمد («توسن، آی ایکس سی و پنج»)
  { key: "aliases", header: "نام‌های دیگر", aliases: ["نام‌های دیگر", "نام دیگر", "اسم‌های دیگر", "اسم دیگر", "تلفظ", "aliases"], width: 24 },
];

export type ImportResult = {
  importId: number;
  total: number;
  inserted: number;
  updated: number;
  failed: number;
  deactivated: number;
  errors: { row: number; message: string }[];
  warnings: { row: number; message: string }[];
  matchedRequests: number;
  /** برگه‌ی «مشخصات مدل‌ها» اگر در فایل بود */
  specs: SpecsImport | null;
};

// ---------- خواندن مقدار سلول ----------


const SCALES: Record<string, number> = { میلیارد: 1e9, میلیون: 1e6, هزار: 1e3 };

/** «1650000000»، «۱٬۶۵۰٬۰۰۰٬۰۰۰»، «1.65 میلیارد» و «۱ میلیارد و ۶۵۰ میلیون» را می‌فهمد */
export function parseNumber(s: string): number | null {
  if (!s) return null;
  let t = toEnDigits(s)
    .replace(/[,٬،]/g, "")
    .replace(/(تومان|تومن|کیلومتر|km)/gi, "")
    .replace(/\//g, ".")
    .trim();
  if (!/(میلیارد|میلیون|هزار)/.test(t)) t = t.replace(/\s/g, "");
  if (!t) return null;
  let total = 0;
  let any = false;
  let lastScale = 0;
  const rest = t.replace(/(\d+(?:\.\d+)?)\s*(میلیارد|میلیون|هزار)?/g, (_m, num: string, scale?: string) => {
    // «۲ میلیارد و ۳۰۰» یعنی ۲ میلیارد و ۳۰۰ میلیون
    const mult = scale ? SCALES[scale] : lastScale >= 1e6 ? lastScale / 1000 : 1;
    total += Number(num) * mult;
    lastScale = mult;
    any = true;
    return "";
  });
  if (!any || rest.replace(/[\sو]/g, "") !== "") return null;
  return Math.round(total);
}

function parseBool(s: string): boolean {
  return ["بله", "دارد", "هست", "اره", "اری", "✓", "✔", "1", "true", "yes", "x", "*"].includes(normalizeFa(s));
}

/**
 * وضعیت خودرو. خالی یعنی موجود (قالب اکسل). وضعیتی که شناخته نشود «مخفی» ثبت می‌شود و هشدار می‌گیرد،
 * چون پیشنهاد دادن خودرویی که شاید فروخته شده از نگفتنش بدتر است.
 */
export function parseStatus(s: string): { status: "available" | "reserved" | "sold" | "hidden"; known: boolean } {
  const t = normalizeFa(s);
  if (!t || t === "available") return { status: "available", known: true };
  if (t.includes("ناموجود") || t.includes("مخفی") || t === "hidden") return { status: "hidden", known: true };
  if (t.includes("موجود")) return { status: "available", known: true }; // «موجود»، «موجود پارکینگ ۱»، «موجود نمایشگاه»
  if (t.includes("رزرو") || t === "reserved") return { status: "reserved", known: true };
  // «فروش» تنها در پنل‌های نمایشگاه معمولاً یعنی فروش انجام شده
  if (t.includes("فروخته") || t.includes("فروش رفته") || t === "فروش" || t === "sold") return { status: "sold", known: true };
  // خودرو در نمایشگاه نیست: «خروج مالک»، «خروج موقت»، «در حال استفاده»، «امانت»
  if (t.includes("خروج") || t.includes("استفاده") || t.includes("امانت")) return { status: "hidden", known: true };
  return { status: "hidden", known: false };
}

/**
 * سال: عدد چهاررقمی؛ اگر هر دو سال میلادی و شمسی آمده باشد («2016-1394») سال شمسی برداشته می‌شود
 * تا با بقیه‌ی موجودی یکدست باشد. («۱۴۰۳» → 1403، «مدل 2024» → 2024)
 */
export function parseYear(s: string): number | null {
  const all = toEnDigits(s).match(/(?<!\d)(1[34]\d\d|19\d\d|20\d\d)(?!\d)/g);
  if (!all) return null;
  return Number(all.find((y) => y.startsWith("13") || y.startsWith("14")) ?? all[0]);
}

/** واحد قیمت از عنوان ستون: «قیمت میلیون تومان» یا «قیمت (میلیارد)» */
function priceUnitOf(header: string): number {
  const h = normalizeFa(header);
  if (h.includes("میلیارد")) return 1e9;
  if (h.includes("میلیون")) return 1e6;
  if (h.includes("هزار")) return 1e3;
  return 1;
}

/** قیمت خودرو باید در این بازه باشد؛ بیرون از آن «قیمت نامشخص» ثبت می‌شود تا دستیار عدد اشتباه نگوید */
export const PRICE_MIN = 50_000_000;
export const PRICE_MAX = 1_000_000_000_000;

/** ستون‌های فایل را با عنوان‌ها تطبیق می‌دهد (اول تطابق دقیق، بعد شامل‌بودن) */
function mapHeaders(headerRow: ExcelJS.Row): Map<ColKey, number> {
  const headers: { idx: number; text: string }[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, col) => {
    headers.push({ idx: col, text: normalizeFa(cellText(cell.value)) });
  });
  const map = new Map<ColKey, number>();
  const used = new Set<number>();
  for (const pass of ["exact", "contains"] as const) {
    for (const col of COLUMNS) {
      if (map.has(col.key)) continue;
      const aliases = col.aliases.map(normalizeFa).sort((a, b) => b.length - a.length);
      const found = headers.find(
        (h) => !used.has(h.idx) && aliases.some((a) => (pass === "exact" ? h.text === a : h.text.includes(a))),
      );
      if (found) {
        map.set(col.key, found.idx);
        used.add(found.idx);
      }
    }
  }
  return map;
}

// ---------- وارد کردن ----------

export async function importInventory(buffer: Buffer, filename: string, fullSync: boolean): Promise<ImportResult> {
  const wb = await loadWorkbook(buffer);
  // برگه‌ی موجودی: اولین برگه‌ی پر که «مشخصات مدل‌ها» یا «راهنما» نیست
  const specsWs = wb.worksheets.find((w) => isSpecsSheet(w.name));
  const carSheets = wb.worksheets.filter((w) => w !== specsWs && !normalizeFa(w.name).includes("راهنما"));
  // برگه‌ی موجودی: برگه‌ای که بیشترین ستون شناخته‌شده (برند و مدل و قیمت و وضعیت و …) را دارد؛
  // فایل‌هایی که چند برگه‌ی فهرست برند و مدل هم دارند، برگه‌ی خودروها را درست پیدا کنند
  const scored = carSheets
    .map((w) => {
      let best = 0;
      for (let r = 1; r <= Math.min(5, w.rowCount); r++) {
        const m = mapHeaders(w.getRow(r));
        if (m.has("brand") && m.has("model")) best = Math.max(best, m.size + (m.has("price_toman") ? 2 : 0));
      }
      return { w, best };
    })
    .filter((x) => x.w.rowCount > 1);
  scored.sort((a, b) => b.best - a.best || b.w.rowCount - a.w.rowCount);
  const ws = scored[0]?.w ?? carSheets[0];
  if (!ws && !specsWs) throw new Error("فایل اکسل هیچ برگه‌ای ندارد");
  await ensureSchema();
  const specs = specsWs ? await importSpecsSheet(specsWs) : null;
  // فقط مشخصات مدل‌ها (بدون برگه‌ی موجودی پر)
  if (specs && (!ws || ws.rowCount <= 1)) {
    return { importId: 0, total: 0, inserted: 0, updated: 0, failed: 0, deactivated: 0, errors: [], warnings: [], matchedRequests: 0, specs };
  }
  if (!ws) throw new Error("فایل اکسل هیچ برگه‌ای ندارد");

  // ردیف عنوان: اولین ردیفی که «برند» و «مدل» دارد (در ۵ ردیف اول)
  let headerRowNo = 1;
  let cols = mapHeaders(ws.getRow(1));
  for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
    const m = mapHeaders(ws.getRow(r));
    if (m.has("brand") && m.has("model")) {
      headerRowNo = r;
      cols = m;
      break;
    }
  }
  if (!cols.has("brand") || !cols.has("model")) {
    throw new Error("ستون‌های «برند» و «مدل» در فایل پیدا نشد. از قالب اکسل استفاده کنید.");
  }

  type CarInput = Record<ColKey, unknown>;
  const cars: { row: number; data: CarInput }[] = [];
  const errors: ImportResult["errors"] = [];
  const warnings: ImportResult["warnings"] = [];
  const priceUnit = cols.has("price_toman") ? priceUnitOf(cellText(ws.getRow(headerRowNo).getCell(cols.get("price_toman")!).value)) : 1;
  /** وضعیت‌های ناشناخته و قیمت‌های غیرعادی یک بار با تعداد گزارش می‌شوند */
  const unknownStatus = new Map<string, { row: number; count: number }>();
  const badPrices: { row: number; text: string }[] = [];

  for (let r = headerRowNo + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: ColKey) => (cols.has(k) ? cellText(row.getCell(cols.get(k)!).value) : "");
    const brand = get("brand");
    const model = get("model");
    if (!brand && !model && !get("price_toman")) continue; // ردیف خالی
    if (!brand || !model) {
      errors.push({ row: r, message: "برند یا مدل خالی است" });
      continue;
    }
    let price = parseNumber(get("price_toman"));
    if (price != null && priceUnit > 1 && !/(میلیارد|میلیون|هزار)/.test(get("price_toman"))) price = price * priceUnit;
    else if (price != null && price > 0 && price < 100000) {
      warnings.push({ row: r, message: `قیمت ${price} کوچک بود؛ به عنوان میلیون تومان در نظر گرفته شد` });
      price = price * 1e6;
    }
    if (get("price_toman") && price == null) {
      // قیمت منفی («-2») هم مثل قیمت غیرعادی است: ردیف ثبت می‌شود، بدون قیمت
      const negative = /^\s*[-−]/.test(get("price_toman")) && parseNumber(get("price_toman").replace(/^\s*[-−]/, "")) != null;
      if (!negative) {
        errors.push({ row: r, message: `قیمت «${get("price_toman")}» عدد نیست` });
        continue;
      }
      badPrices.push({ row: r, text: get("price_toman") });
    }
    if (price != null && price !== 0 && (price < PRICE_MIN || price > PRICE_MAX)) {
      badPrices.push({ row: r, text: get("price_toman") });
      price = null;
    }
    if (price === 0) price = null; // صفر یعنی قیمت وارد نشده
    const st = parseStatus(get("status"));
    if (!st.known) {
      const key = get("status");
      const u = unknownStatus.get(key) ?? { row: r, count: 0 };
      u.count++;
      unknownStatus.set(key, u);
    }
    const year = parseYear(get("year"));
    const mileage = parseNumber(get("mileage_km"));
    let condition = get("condition");
    if (!condition) condition = mileage === 0 ? "صفر" : "کارکرده";
    if (normalizeFa(condition) === "نو") condition = "صفر";
    let code = get("code");
    if (!code) {
      code =
        "X-" +
        crypto
          .createHash("sha1")
          .update(normalizeFa([brand, model, get("trim"), year, get("color"), mileage].join("|")))
          .digest("hex")
          .slice(0, 8)
          .toUpperCase();
    }
    cars.push({
      row: r,
      data: {
        code: toEnDigits(code),
        brand,
        model,
        trim: get("trim") || null,
        year,
        color: get("color") || null,
        mileage_km: mileage,
        gearbox: get("gearbox") || null,
        fuel: get("fuel") || null,
        body_type: get("body_type") || null,
        condition,
        body_status: get("body_status") || null,
        price_toman: price,
        negotiable: parseBool(get("negotiable")),
        installment: parseBool(get("installment")),
        status: st.status,
        description: get("description") || null,
        aliases: get("aliases") || null,
      },
    });
  }

  for (const [value, u] of unknownStatus) {
    warnings.push({
      row: u.row,
      message: `وضعیت «${value}» شناخته نشد؛ ${u.count.toLocaleString("fa-IR")} خودرو «مخفی» ثبت شد تا به مشتری پیشنهاد نشود. اگر یعنی موجود، در فایل «موجود» بنویسید.`,
    });
  }
  if (badPrices.length) {
    warnings.push({
      row: badPrices[0].row,
      message: `${badPrices.length.toLocaleString("fa-IR")} قیمت غیرعادی بود (منفی، کمتر از ۵۰ میلیون یا بیشتر از هزار میلیارد تومان؛ مثلاً «${badPrices[0].text}» در ردیف ${badPrices[0].row.toLocaleString("fa-IR")})؛ این خودروها «قیمت اعلام نشده» ثبت شدند و دستیار قیمتشان را به کارشناس فروش ارجاع می‌دهد.`,
    });
  }

  // کد تکراری در فایل
  const seen = new Map<string, number>();
  for (const c of cars) {
    const code = String(c.data.code);
    if (seen.has(code)) warnings.push({ row: c.row, message: `کد ${code} تکراری است (ردیف ${seen.get(code)})؛ ردیف آخر ذخیره شد` });
    seen.set(code, c.row);
  }

  const parseErrors = errors.length;
  await ensureSchema();
  const client = await pool.connect();
  let importId = 0;
  let inserted = 0;
  let updated = 0;
  let deactivated = 0;
  const freshIds: number[] = [];
  try {
    await client.query("BEGIN");
    importId = (
      await client.query<{ id: number }>("INSERT INTO inventory_imports (filename) VALUES ($1) RETURNING id", [filename])
    ).rows[0].id;

    for (const { row, data } of cars) {
      try {
        await client.query("SAVEPOINT car_row");
        const res = await client.query<{ inserted: boolean; id: number; prev_status: string | null; prev_price: number | null }>(
          `WITH prev AS (SELECT status, price_toman FROM cars WHERE code = $1)
           INSERT INTO cars (code, brand, model, trim, year, color, mileage_km, gearbox, fuel, body_type, condition,
                             body_status, price_toman, negotiable, installment, status, description, aliases,
                             last_import_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
           ON CONFLICT (code) DO UPDATE SET
             brand = EXCLUDED.brand, model = EXCLUDED.model, trim = EXCLUDED.trim, year = EXCLUDED.year,
             color = EXCLUDED.color, mileage_km = EXCLUDED.mileage_km, gearbox = EXCLUDED.gearbox, fuel = EXCLUDED.fuel,
             body_type = EXCLUDED.body_type, condition = EXCLUDED.condition, body_status = EXCLUDED.body_status,
             price_toman = EXCLUDED.price_toman, negotiable = EXCLUDED.negotiable, installment = EXCLUDED.installment,
             status = EXCLUDED.status, description = EXCLUDED.description, last_import_id = EXCLUDED.last_import_id,
             -- اگر فایل ستون «نام‌های دیگر» نداشت، نام‌های قبلی پاک نشود
             aliases = CASE WHEN $20::boolean THEN EXCLUDED.aliases ELSE cars.aliases END,
             updated_at = now()
           RETURNING (xmax = 0) AS inserted, id,
                     (SELECT status FROM prev) AS prev_status, (SELECT price_toman FROM prev) AS prev_price`,
          [
            data.code, data.brand, data.model, data.trim, data.year, data.color, data.mileage_km, data.gearbox,
            data.fuel, data.body_type, data.condition, data.body_status, data.price_toman, data.negotiable,
            data.installment, data.status, data.description, data.aliases, importId, cols.has("aliases"),
          ],
        );
        await client.query("RELEASE SAVEPOINT car_row");
        const r = res.rows[0];
        if (r.inserted) inserted++;
        else updated++;
        const priceDropped = r.prev_price != null && data.price_toman != null && Number(data.price_toman) < r.prev_price;
        const becameAvailable = !r.prev_status || !["available", "reserved"].includes(r.prev_status);
        if (data.status === "available" && (r.inserted || becameAvailable || priceDropped)) freshIds.push(r.id);
      } catch (e) {
        await client.query("ROLLBACK TO SAVEPOINT car_row");
        errors.push({ row, message: e instanceof Error ? e.message : "خطای ذخیره" });
      }
    }

    if (fullSync && cars.length > 0) {
      const codes = cars.map((c) => String(c.data.code));
      const res = await client.query(
        `UPDATE cars SET status = 'hidden', updated_at = now()
          WHERE status IN ('available', 'reserved') AND code <> ALL($1::text[])`,
        [codes],
      );
      deactivated = res.rowCount ?? 0;
    }

    await client.query(
      `UPDATE inventory_imports SET rows_total = $2, rows_inserted = $3, rows_updated = $4, rows_failed = $5,
              rows_deactivated = $6, errors = $7 WHERE id = $1`,
      [importId, cars.length + parseErrors, inserted, updated, errors.length, deactivated,
        JSON.stringify([...errors, ...warnings].slice(0, 200))],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }

  invalidateCarVocab();
  const matchedRequests = await matchRequests(freshIds);
  return {
    importId,
    total: cars.length + parseErrors,
    inserted,
    updated,
    failed: errors.length,
    deactivated,
    errors,
    warnings,
    matchedRequests,
    specs,
  };
}

/** درخواست‌های خرید باز را با خودروهای تازه تطبیق می‌دهد و به n8n خبر می‌دهد */
export async function matchRequests(carIds: number[]): Promise<number> {
  if (!carIds.length) return 0;
  const matches = await q<{ request_id: number; car_ids: number[] }>(
    `SELECT r.id AS request_id, array_agg(c.id ORDER BY c.price_toman) AS car_ids
       FROM car_requests r
       JOIN cars c ON c.id = ANY($1::bigint[]) AND c.status = 'available'
        AND (r.budget_max IS NULL OR c.price_toman <= r.budget_max * 1.05)
        AND (r.budget_min IS NULL OR c.price_toman >= r.budget_min * 0.9)
        AND (r.brand IS NULL OR c.search_text LIKE '%' || normalize_fa(r.brand) || '%')
        AND (r.model IS NULL OR c.search_text LIKE '%' || normalize_fa(r.model) || '%')
        AND (r.body_type IS NULL OR normalize_fa(c.body_type) LIKE '%' || normalize_fa(r.body_type) || '%')
        AND (r.gearbox IS NULL OR normalize_fa(c.gearbox) LIKE '%' || normalize_fa(r.gearbox) || '%')
        AND (r.condition IS NULL OR normalize_fa(c.condition) LIKE '%' || normalize_fa(r.condition) || '%')
        AND NOT (c.id = ANY(r.matched_car_ids))
      WHERE r.status IN ('open', 'matched') AND r.customer_id IS NOT NULL
        AND (r.budget_max IS NOT NULL OR r.brand IS NOT NULL OR r.model IS NOT NULL OR r.body_type IS NOT NULL)
      GROUP BY r.id`,
    [carIds],
  );
  if (!matches.length) return 0;
  for (const m of matches) {
    await q(
      `UPDATE car_requests SET status = 'matched', matched_car_ids = matched_car_ids || $2::bigint[], updated_at = now()
        WHERE id = $1`,
      [m.request_id, m.car_ids],
    );
  }
  // هر مشتری فقط یک پیام بگیرد، حتی اگر چند درخواست باز داشته باشد
  const reqs = await q<{ id: number; customer_id: number; customer_name: string | null; customer_phone: string | null }>(
    `SELECT r.id, r.customer_id, cu.name AS customer_name, cu.phone AS customer_phone
       FROM car_requests r JOIN customers cu ON cu.id = r.customer_id WHERE r.id = ANY($1::bigint[])`,
    [matches.map((m) => m.request_id)],
  );
  const cars = await q<{ id: number; code: string; title: string; year: number | null; price_toman: number }>(
    `SELECT id, code, brand || ' ' || model || COALESCE(' ' || trim, '') AS title, year, price_toman
       FROM cars WHERE id = ANY($1::bigint[]) ORDER BY price_toman`,
    [carIds],
  );
  const carIdsByRequest = new Map(matches.map((m) => [m.request_id, m.car_ids]));
  const byCustomer = new Map<number, { customer_name: string | null; customer_phone: string | null; request_ids: number[]; carIds: Set<number> }>();
  for (const r of reqs) {
    const entry = byCustomer.get(r.customer_id) ?? { customer_name: r.customer_name, customer_phone: r.customer_phone, request_ids: [], carIds: new Set<number>() };
    entry.request_ids.push(r.id);
    for (const id of carIdsByRequest.get(r.id) ?? []) entry.carIds.add(Number(id));
    byCustomer.set(r.customer_id, entry);
  }
  const shop = await getShop();
  await notifyN8n("inventory-matched", {
    matches: [...byCustomer.entries()].map(([customer_id, e]) => ({
      customer_id,
      customer_name: e.customer_name,
      customer_phone: e.customer_phone,
      request_ids: e.request_ids,
      cars: cars
        .filter((c) => e.carIds.has(c.id))
        .map((c) => ({ code: c.code, title: c.title, year: c.year, price_toman: c.price_toman, price_text: formatToman(c.price_toman) })),
    })),
    shop: { name: shop.name, address: shop.address, phone: shop.phone, salesPhone: shop.salesPhone },
  });
  return matches.length;
}

// ---------- قالب و خروجی اکسل ----------

const SAMPLE_ROWS: Record<string, unknown>[] = [
  { code: "A-1", brand: "پژو", model: "۲۰۷", trim: "دنده‌ای پانوراما", year: 1403, color: "سفید", mileage_km: 0, gearbox: "دنده‌ای", fuel: "بنزینی", body_type: "هاچبک", condition: "صفر", body_status: "بی‌رنگ", price_toman: 1150000000, negotiable: "خیر", installment: "بله", status: "موجود", description: "", aliases: "" },
  { code: "A-2", brand: "تویوتا", model: "کمری", trim: "هیبرید GLX", year: 2018, color: "مشکی", mileage_km: 95000, gearbox: "اتوماتیک", fuel: "هیبرید", body_type: "سدان", condition: "کارکرده", body_status: "یک لکه رنگ", price_toman: 3900000000, negotiable: "بله", installment: "خیر", status: "موجود", description: "سرویس‌ها در نمایندگی", aliases: "کامری" },
];

export async function buildWorkbook(
  rows: Record<string, unknown>[],
  specRows: Record<string, unknown>[] | "template" = "template",
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Car shop AI receptionist";
  const ws = wb.addWorksheet("موجودی", { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D4ED8" } };
  header.alignment = { vertical: "middle", horizontal: "center" };
  header.height = 22;
  for (const r of rows) ws.addRow(r);
  ws.getColumn("price_toman").numFmt = "#,##0";
  ws.getColumn("mileage_km").numFmt = "#,##0";
  const last = Math.max(rows.length + 200, 500);
  COLUMNS.forEach((c, i) => {
    if (!c.options) return;
    const letter = ws.getColumn(i + 1).letter;
    for (let r = 2; r <= last; r++) {
      ws.getCell(`${letter}${r}`).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [`"${c.options.join(",")}"`],
      };
    }
  });

  const help = wb.addWorksheet("راهنما", { views: [{ rightToLeft: true }] });
  help.getColumn(1).width = 110;
  [
    "راهنمای فایل موجودی",
    "۱. هر ردیف یک خودرو است. ستون‌های «برند» و «مدل» اجباری‌اند.",
    "۲. «کد» برای هر خودرو یکتا باشد؛ با آپلود دوباره، خودرو با همان کد به‌روز می‌شود.",
    "۳. قیمت را به تومان و کامل بنویسید (مثلاً 1150000000). اگر عدد کوچک‌تر از ۱۰۰ هزار باشد، به عنوان میلیون تومان خوانده می‌شود.",
    "۴. ستون «وضعیت»: موجود، رزرو، فروخته‌شده یا مخفی. خالی یعنی موجود.",
    "۵. اگر گزینه‌ی «همگام‌سازی کامل» را بزنید، خودروهایی که در فایل نیستند از موجودی مخفی می‌شوند.",
    "۶. ستون‌های «قابل مذاکره» و «فروش اقساطی»: بله یا خیر.",
    "۷. دستیار هوشمند فقط خودروهای «موجود» و «رزرو» را به مشتری معرفی می‌کند.",
    "۸. ستون «نام‌های دیگر» اختیاری است: تلفظ یا نوشتار دیگر نام خودرو، جدا با ویرگول (مثلاً برای «توسان»: توسن، آی ایکس سی و پنج). دستیار این نام‌ها را در گفتگو و جستجو می‌فهمد.",
    "   شکل گفتاری عدد و حرف («دویست و شش» برای ۲۰۶، «اس فایو» برای S5) و نام‌های رایج بازار را لازم نیست بنویسید.",
    "۹. برگه‌ی «مشخصات مدل‌ها» برای پیشنهاد و مقایسه است: برای هر مدل یک ردیف (نه هر خودرو). مصرف سوخت به لیتر در صد کیلومتر،",
    "   هزینه‌ی نگهداری (کم/متوسط/زیاد)، قطعات (فراوان/متوسط/کمیاب)، نقدشوندگی (بالا/متوسط/پایین)، امکانات، ایمنی، نقاط قوت و ضعف.",
    "   دستیار فقط از همین اطلاعات مقایسه می‌کند؛ هر ستونی خالی باشد، درباره‌اش حدس نمی‌زند و مشتری را به کارشناس فروش ارجاع می‌دهد.",
    "   «تیپ» را فقط وقتی بنویسید که مشخصات یک تیپ با بقیه فرق دارد. می‌توانید فایلی با فقط همین برگه هم بارگذاری کنید.",
  ].forEach((t, i) => {
    const cell = help.getCell(`A${i + 1}`);
    cell.value = t;
    if (i === 0) cell.font = { bold: true, size: 14 };
  });

  addSpecsSheet(wb, specRows);

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out as ArrayBuffer);
}

export const buildTemplate = () => buildWorkbook(SAMPLE_ROWS);

const STATUS_FA: Record<string, string> = { available: "موجود", reserved: "رزرو", sold: "فروخته‌شده", hidden: "مخفی" };

export async function exportInventory(): Promise<Buffer> {
  const cars = await q<Record<string, unknown>>(
    `SELECT code, brand, model, trim, year, color, mileage_km, gearbox, fuel, body_type, condition, body_status,
            price_toman, negotiable, installment, status, description, aliases
       FROM cars ORDER BY status = 'available' DESC, brand, model`,
  );
  return buildWorkbook(
    cars.map((c) => ({
      ...c,
      negotiable: c.negotiable ? "بله" : "خیر",
      installment: c.installment ? "بله" : "خیر",
      status: STATUS_FA[String(c.status)] ?? c.status,
    })),
    await specsForExport(),
  );
}
