// مشخصات مدل‌ها (مصرف سوخت، هزینه‌ی نگهداری، قطعات، نقدشوندگی، امکانات ...)
// برای پیشنهاد و مقایسه‌ی خودروها. منبع: برگه‌ی «مشخصات مدل‌ها» در اکسل موجودی.
// دستیار فقط از همین داده‌ها مقایسه می‌کند؛ اگر چیزی ثبت نشده باشد، به کارشناس فروش ارجاع می‌دهد.

import type ExcelJS from "exceljs";
import { cellText } from "./excel";
import { q } from "./db";
import { normalizeFa, toEnDigits, toFaDigits } from "./persian";

export type Level3 = "low" | "medium" | "high";

export type CarSpec = {
  id: number;
  brand: string;
  model: string;
  trim: string | null;
  engine: string | null;
  fuel_city: number | null;
  fuel_combined: number | null;
  maintenance: Level3 | null;
  maintenance_note: string | null;
  parts: "easy" | "medium" | "hard" | null;
  resale: "high" | "medium" | "low" | null;
  features: string | null;
  safety: string | null;
  pros: string | null;
  cons: string | null;
  suitable_for: string | null;
  source_note: string | null;
};

export const MAINTENANCE_FA: Record<string, string> = { low: "کم", medium: "متوسط", high: "زیاد" };
export const PARTS_FA: Record<string, string> = { easy: "فراوان و ارزان", medium: "متوسط", hard: "گران یا کمیاب" };
export const RESALE_FA: Record<string, string> = { high: "بالا", medium: "متوسط", low: "پایین" };

const num = (v: unknown): number | null => (v == null || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

/** «۷٫۵ لیتر در صد کیلومتر» */
export function fuelText(s: Pick<CarSpec, "fuel_city" | "fuel_combined">): string | null {
  const comb = num(s.fuel_combined);
  const city = num(s.fuel_city);
  const fmt = (n: number) => toFaDigits(String(n).replace(".", "٫"));
  if (comb != null && city != null && city !== comb) return `حدود ${fmt(comb)} لیتر در صد کیلومتر (در شهر حدود ${fmt(city)})`;
  if (comb != null) return `حدود ${fmt(comb)} لیتر در صد کیلومتر`;
  if (city != null) return `در شهر حدود ${fmt(city)} لیتر در صد کیلومتر`;
  return null;
}

/** مشخصات برای مدل زبانی: فقط فیلدهای پرشده، به فارسی */
export function specForAgent(s: CarSpec | null | undefined): Record<string, string> | null {
  if (!s) return null;
  const out: Record<string, string | null> = {
    engine: s.engine,
    fuel_consumption: fuelText(s),
    maintenance_cost: s.maintenance ? `${MAINTENANCE_FA[s.maintenance]}${s.maintenance_note ? ` (${s.maintenance_note})` : ""}` : s.maintenance_note,
    parts: s.parts ? PARTS_FA[s.parts] : null,
    resale: s.resale ? RESALE_FA[s.resale] : null,
    features: s.features,
    safety: s.safety,
    pros: s.pros,
    cons: s.cons,
    suitable_for: s.suitable_for,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v)) as Record<string, string>;
}

/** فیلدهای مقایسه‌ای که برای این مدل ثبت نشده (دستیار درباره‌شان حدس نمی‌زند) */
export function missingSpecFields(s: CarSpec | null | undefined): string[] {
  const labels: [keyof CarSpec | "fuel", string][] = [
    ["fuel", "مصرف سوخت"],
    ["maintenance", "هزینه‌ی نگهداری"],
    ["resale", "نقدشوندگی"],
    ["features", "امکانات"],
    ["safety", "ایمنی"],
  ];
  if (!s) return labels.map(([, l]) => l);
  return labels
    .filter(([k]) => (k === "fuel" ? s.fuel_city == null && s.fuel_combined == null : !s[k as keyof CarSpec]))
    .map(([, l]) => l);
}

type CarKey = { id: number; brand: string; model: string; trim: string | null };

/**
 * مشخصات هر خودرو را پیدا می‌کند: اول همان برند و مدل با همان تیپ، بعد همان برند و مدل بدون تیپ،
 * بعد مدلی که نامش در نام خودرو آمده (مثلاً مشخصات «پارس» برای «پارس TU5»).
 */
export async function specsForCars(cars: CarKey[]): Promise<Map<number, CarSpec>> {
  const out = new Map<number, CarSpec>();
  if (!cars.length) return out;
  const rows = await q<CarSpec & { car_id: number }>(
    `SELECT c.id AS car_id, s.*
       FROM cars c
       JOIN LATERAL (
         SELECT s.* FROM car_specs s
          WHERE normalize_fa(s.brand) = normalize_fa(c.brand)
            AND (s.match_key = normalize_fa(c.brand || ' ' || c.model)
                 OR normalize_fa(c.model) LIKE normalize_fa(s.model) || '%')
            AND (s.trim_key = '' OR s.trim_key = normalize_fa(coalesce(c.trim, '')))
          ORDER BY (s.match_key = normalize_fa(c.brand || ' ' || c.model)) DESC, (s.trim_key <> '') DESC,
                   length(s.model) DESC
          LIMIT 1
       ) s ON true
      WHERE c.id = ANY($1::bigint[])`,
    [cars.map((c) => c.id)],
  );
  for (const r of rows) {
    const { car_id, ...spec } = r;
    out.set(Number(car_id), {
      ...spec,
      fuel_city: num(spec.fuel_city),
      fuel_combined: num(spec.fuel_combined),
    });
  }
  return out;
}

// ---------- برگه‌ی اکسل «مشخصات مدل‌ها» ----------

export const SPECS_SHEET = "مشخصات مدل‌ها";

type SpecCol =
  | "brand" | "model" | "trim" | "engine" | "fuel_city" | "fuel_combined" | "maintenance" | "maintenance_note"
  | "parts" | "resale" | "features" | "safety" | "pros" | "cons" | "suitable_for" | "source_note";

export const SPEC_COLUMNS: { key: SpecCol; header: string; aliases: string[]; width: number; options?: string[] }[] = [
  { key: "brand", header: "برند", aliases: ["برند", "شرکت", "brand"], width: 14 },
  { key: "model", header: "مدل", aliases: ["مدل", "نام خودرو", "model"], width: 18 },
  { key: "trim", header: "تیپ (اختیاری)", aliases: ["تیپ", "نسخه", "trim"], width: 14 },
  { key: "engine", header: "موتور و گیربکس", aliases: ["موتور", "موتور و گیربکس", "engine"], width: 26 },
  { key: "fuel_city", header: "مصرف شهری (لیتر)", aliases: ["مصرف شهری", "مصرف در شهر"], width: 12 },
  { key: "fuel_combined", header: "مصرف ترکیبی (لیتر)", aliases: ["مصرف ترکیبی", "مصرف سوخت", "مصرف", "مصرف میانگین"], width: 12 },
  { key: "maintenance", header: "هزینه‌ی نگهداری", aliases: ["هزینه نگهداری", "هزینه‌ی نگهداری", "نگهداری"], width: 12, options: ["کم", "متوسط", "زیاد"] },
  { key: "maintenance_note", header: "توضیح نگهداری", aliases: ["توضیح نگهداری", "توضیحات نگهداری"], width: 26 },
  { key: "parts", header: "قطعات", aliases: ["قطعات", "قطعه", "لوازم یدکی"], width: 12, options: ["فراوان", "متوسط", "کمیاب"] },
  { key: "resale", header: "نقدشوندگی", aliases: ["نقدشوندگی", "نقد شوندگی", "فروش مجدد", "ارزش فروش"], width: 12, options: ["بالا", "متوسط", "پایین"] },
  { key: "features", header: "امکانات", aliases: ["امکانات", "آپشن", "آپشن‌ها"], width: 34 },
  { key: "safety", header: "ایمنی", aliases: ["ایمنی", "امکانات ایمنی"], width: 28 },
  { key: "pros", header: "نقاط قوت", aliases: ["نقاط قوت", "مزایا", "مزیت"], width: 30 },
  { key: "cons", header: "نقاط ضعف", aliases: ["نقاط ضعف", "معایب", "عیب"], width: 30 },
  { key: "suitable_for", header: "مناسب برای", aliases: ["مناسب برای", "کاربرد"], width: 22 },
  { key: "source_note", header: "منبع اطلاعات", aliases: ["منبع", "منبع اطلاعات"], width: 18 },
];

function level(s: string, map: Record<string, string[]>): string | null {
  const t = normalizeFa(s);
  if (!t) return null;
  for (const [key, words] of Object.entries(map)) if (words.some((w) => t.includes(normalizeFa(w)))) return key;
  return null;
}

const MAINT_WORDS = { low: ["کم", "پایین", "ارزان", "low"], high: ["زیاد", "بالا", "گران", "high"], medium: ["متوسط", "معمولی", "medium"] };
const PARTS_WORDS = { easy: ["فراوان", "زیاد", "ارزان", "راحت", "easy"], hard: ["کمیاب", "گران", "سخت", "hard"], medium: ["متوسط", "medium"] };
const RESALE_WORDS = { high: ["بالا", "زیاد", "خوب", "high"], low: ["پایین", "کم", "low"], medium: ["متوسط", "medium"] };

/** «۷٫۵»، «7.5 لیتر»، «۷/۵» → 7.5 */
export function parseLiters(s: string): number | null {
  const t = toEnDigits(s).replace(/[٫/]/g, ".").replace(/[^\d.]/g, "");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 && n < 50 ? Math.round(n * 10) / 10 : null;
}

function mapSpecHeaders(row: ExcelJS.Row): Map<SpecCol, number> {
  const headers: { idx: number; text: string }[] = [];
  row.eachCell({ includeEmpty: false }, (cell, col) => headers.push({ idx: col, text: normalizeFa(cellText(cell.value)) }));
  const map = new Map<SpecCol, number>();
  const used = new Set<number>();
  for (const pass of ["exact", "contains"] as const) {
    for (const col of SPEC_COLUMNS) {
      if (map.has(col.key)) continue;
      const aliases = [col.header, ...col.aliases].map(normalizeFa).sort((a, b) => b.length - a.length);
      const found = headers.find((h) => !used.has(h.idx) && aliases.some((a) => (pass === "exact" ? h.text === a : h.text.includes(a))));
      if (found) {
        map.set(col.key, found.idx);
        used.add(found.idx);
      }
    }
  }
  return map;
}

export function isSpecsSheet(name: string): boolean {
  return normalizeFa(name).includes(normalizeFa("مشخصات"));
}

export type SpecsImport = { total: number; saved: number; errors: { row: number; message: string }[] };

/** برگه‌ی مشخصات را می‌خواند و برای هر برند/مدل/تیپ ذخیره یا به‌روز می‌کند */
export async function importSpecsSheet(ws: ExcelJS.Worksheet): Promise<SpecsImport> {
  const result: SpecsImport = { total: 0, saved: 0, errors: [] };
  let headerRowNo = 0;
  let cols = new Map<SpecCol, number>();
  for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
    const m = mapSpecHeaders(ws.getRow(r));
    if (m.has("brand") && m.has("model")) {
      headerRowNo = r;
      cols = m;
      break;
    }
  }
  if (!headerRowNo) {
    result.errors.push({ row: 1, message: "در برگه‌ی مشخصات ستون‌های «برند» و «مدل» پیدا نشد" });
    return result;
  }
  for (let r = headerRowNo + 1; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const get = (k: SpecCol) => (cols.has(k) ? cellText(row.getCell(cols.get(k)!).value).trim() : "");
    const brand = get("brand");
    const model = get("model");
    if (!brand && !model) continue;
    result.total++;
    if (!brand || !model) {
      result.errors.push({ row: r, message: "برند یا مدل خالی است" });
      continue;
    }
    const v = {
      trim: get("trim") || null,
      engine: get("engine") || null,
      fuel_city: parseLiters(get("fuel_city")),
      fuel_combined: parseLiters(get("fuel_combined")),
      maintenance: level(get("maintenance"), MAINT_WORDS),
      maintenance_note: get("maintenance_note") || null,
      parts: level(get("parts"), PARTS_WORDS),
      resale: level(get("resale"), RESALE_WORDS),
      features: get("features") || null,
      safety: get("safety") || null,
      pros: get("pros") || null,
      cons: get("cons") || null,
      suitable_for: get("suitable_for") || null,
      source_note: get("source_note") || null,
    };
    try {
      await q(
        `INSERT INTO car_specs (brand, model, trim, engine, fuel_city, fuel_combined, maintenance, maintenance_note, parts,
                                resale, features, safety, pros, cons, suitable_for, source_note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (match_key, trim_key) DO UPDATE SET
           brand = EXCLUDED.brand, model = EXCLUDED.model, trim = EXCLUDED.trim, engine = EXCLUDED.engine,
           fuel_city = EXCLUDED.fuel_city, fuel_combined = EXCLUDED.fuel_combined, maintenance = EXCLUDED.maintenance,
           maintenance_note = EXCLUDED.maintenance_note, parts = EXCLUDED.parts, resale = EXCLUDED.resale,
           features = EXCLUDED.features, safety = EXCLUDED.safety, pros = EXCLUDED.pros, cons = EXCLUDED.cons,
           suitable_for = EXCLUDED.suitable_for, source_note = EXCLUDED.source_note, updated_at = now()`,
        [brand, model, ...Object.values(v)],
      );
      result.saved++;
    } catch (e) {
      result.errors.push({ row: r, message: e instanceof Error ? e.message : "خطای ذخیره" });
    }
  }
  return result;
}

const SAMPLE_SPEC_ROW: Record<string, unknown> = {
  brand: "پژو",
  model: "۲۰۷",
  trim: "",
  engine: "۱٫۶ لیتری TU5",
  fuel_city: 9,
  fuel_combined: 7.5,
  maintenance: "کم",
  maintenance_note: "سرویس دوره‌ای ارزان",
  parts: "فراوان",
  resale: "بالا",
  features: "سقف شیشه‌ای، شیشه‌برقی، سیستم صوتی",
  safety: "دو کیسه‌هوا، ترمز ABS",
  pros: "قطعات ارزان، فروش راحت",
  cons: "فضای عقب محدود",
  suitable_for: "شهری، اولین خودرو",
  source_note: "کارشناس نمایشگاه",
};

/** برگه‌ی مشخصات را به فایل اکسل اضافه می‌کند (قالب: یک ردیف نمونه؛ خروجی: مشخصات فعلی) */
export function addSpecsSheet(wb: ExcelJS.Workbook, rows: Record<string, unknown>[] | "template") {
  const ws = wb.addWorksheet(SPECS_SHEET, { views: [{ rightToLeft: true, state: "frozen", ySplit: 1 }] });
  ws.columns = SPEC_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF047857" } };
  header.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  header.height = 30;
  for (const r of rows === "template" ? [SAMPLE_SPEC_ROW] : rows) ws.addRow(r);
  const last = Math.max((rows === "template" ? 1 : rows.length) + 100, 200);
  SPEC_COLUMNS.forEach((c, i) => {
    if (!c.options) return;
    const letter = ws.getColumn(i + 1).letter;
    for (let r = 2; r <= last; r++) {
      ws.getCell(`${letter}${r}`).dataValidation = { type: "list", allowBlank: true, formulae: [`"${c.options.join(",")}"`] };
    }
  });
}

const LEVEL_BACK = {
  maintenance: { low: "کم", medium: "متوسط", high: "زیاد" },
  parts: { easy: "فراوان", medium: "متوسط", hard: "کمیاب" },
  resale: { high: "بالا", medium: "متوسط", low: "پایین" },
} as const;

export async function specsForExport(): Promise<Record<string, unknown>[]> {
  const rows = await q<CarSpec>("SELECT * FROM car_specs ORDER BY brand, model, trim NULLS FIRST");
  return rows.map((s) => ({
    ...s,
    fuel_city: num(s.fuel_city),
    fuel_combined: num(s.fuel_combined),
    maintenance: s.maintenance ? LEVEL_BACK.maintenance[s.maintenance] : "",
    parts: s.parts ? LEVEL_BACK.parts[s.parts] : "",
    resale: s.resale ? LEVEL_BACK.resale[s.resale] : "",
  }));
}
