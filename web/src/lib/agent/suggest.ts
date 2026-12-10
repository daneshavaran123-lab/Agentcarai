// پیشنهاد هوشمند خودرو: امتیازدهی خودروهای موجود بر اساس بودجه، کاربرد و اولویت‌های مشتری
// و ساخت دلیل‌های کوتاه فارسی فقط از داده‌های ثبت‌شده (نه حدس).
// مقایسه: تفاوت‌های قطعی دو یا سه خودرو (قیمت، سال، کارکرد، مصرف، نگهداری، نقدشوندگی).

import { normalizeFa, numberToWords, toFaDigits } from "../persian";
import { MAINTENANCE_FA, RESALE_FA, type CarSpec } from "../specs";

export type RankCar = {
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
  price_toman: number | null;
  negotiable: boolean;
  installment: boolean;
  status: string;
};

export type Need = {
  budget_min?: number | null;
  budget_max?: number | null;
  /** کاربرد و اولویت‌ها به زبان مشتری: «خانوادگی، کم‌مصرف، نقدشوندگی» */
  usage?: string | null;
  priorities?: string | null;
  color?: string | null;
  payment_method?: string | null;
};

export type Ranked<T extends RankCar = RankCar> = { car: T; score: number; reasons: string[] };

type Pref = "city" | "family" | "travel" | "work" | "first" | "economy" | "maintenance" | "resale" | "comfort" | "safety" | "new" | "space";

const PREF_WORDS: Record<Pref, string[]> = {
  city: ["شهری", "شهر", "ترافیک", "رفت و امد", "رفت‌وآمد"],
  family: ["خانواده", "خانوادگی", "بچه", "زن و بچه", "نفره"],
  travel: ["سفر", "جاده", "مسافرت", "بین شهری"],
  work: ["کار", "تاکسی", "اسنپ", "تپسی", "مسافرکشی", "اینترنتی", "درامد"],
  first: ["اولین", "ماشین اول", "خودروی اول", "تازه کار", "تازه‌کار", "اولین ماشین"],
  economy: ["کم مصرف", "کم‌مصرف", "مصرف", "بنزین", "سوخت", "اقتصادی", "به صرفه", "به‌صرفه"],
  maintenance: ["نگهداری", "خرج", "قطعات", "قطعه", "تعمیر", "کم هزینه", "کم‌هزینه", "کم خرج", "کم‌خرج"],
  resale: ["نقد", "نقدشوندگی", "فروش مجدد", "سرمایه", "ضرر", "افت قیمت", "زود فروش"],
  comfort: ["راحت", "راحتی", "امکانات", "اتومات", "اتوماتیک", "لوکس", "رفاهی", "فول"],
  safety: ["ایمن", "ایمنی", "کیسه هوا", "کیسه‌هوا", "امنیت"],
  new: ["صفر", "نو", "کم کارکرد", "کم‌کارکرد", "سالم"],
  space: ["جادار", "بزرگ", "فضا", "صندوق", "شاسی بلند", "شاسی‌بلند"],
};

/** اولویت‌هایی که از حرف مشتری برمی‌آید */
export function prefsOf(text: string | null | undefined): Set<Pref> {
  const t = ` ${normalizeFa(text ?? "")} `;
  const out = new Set<Pref>();
  for (const [p, words] of Object.entries(PREF_WORDS) as [Pref, string[]][]) {
    if (words.some((w) => t.includes(normalizeFa(w)))) out.add(p);
  }
  return out;
}

const has = (s: string | null | undefined, ...words: string[]) => {
  const t = normalizeFa(s ?? "");
  return words.some((w) => t.includes(normalizeFa(w)));
};

function bodyOf(c: RankCar): "suv" | "sedan" | "hatch" | "van" | null {
  if (has(c.body_type, "شاسی", "کراس")) return "suv";
  if (has(c.body_type, "سدان")) return "sedan";
  if (has(c.body_type, "هاچ")) return "hatch";
  if (has(c.body_type, "وانت", "ون")) return "van";
  return null;
}

/** سال شمسی (سال میلادی خودروهای وارداتی هم تبدیل می‌شود) */
export function jalaliYear(y: number | null | undefined): number | null {
  if (!y) return null;
  return y > 1900 ? y - 621 : y;
}

const fa1 = (n: number) => toFaDigits(String(Math.round(n * 10) / 10).replace(".", "٫"));

/** امتیاز و دلیل‌های هر خودرو؛ دلیل‌ها فقط از داده‌های ثبت‌شده ساخته می‌شوند */
export function scoreCar(c: RankCar, spec: CarSpec | null | undefined, need: Need, nowJalaliYear: number): Ranked {
  const prefs = prefsOf(`${need.usage ?? ""} ${need.priorities ?? ""}`);
  const parts: [number, string | null][] = [];
  const add = (w: number, reason: string | null = null) => parts.push([w, reason]);
  const price = c.price_toman ?? 0;
  const body = bodyOf(c);
  const auto = has(c.gearbox, "اتومات");
  const fuel = spec?.fuel_combined ?? spec?.fuel_city ?? null;

  // بودجه: داخل بودجه بهتر؛ نزدیک سقف بودجه یعنی بیشترین خودرو با همان پول
  if (need.budget_max && price) {
    if (price <= need.budget_max) add(8 + 10 * (price / need.budget_max), "داخل بودجه‌ی شما");
    else add(-6, "کمی بالاتر از بودجه");
  }

  // کاربرد
  if (prefs.has("city")) {
    if (body === "hatch") add(6, "جمع‌وجور و مناسب شهر");
    else if (body === "sedan") add(3);
    else if (body === "suv") add(-2);
    if (auto) add(5, "اتوماتیک، راحت در ترافیک");
  }
  if (prefs.has("family") || prefs.has("space")) {
    if (body === "suv") add(9, "شاسی‌بلند و جادار");
    else if (body === "sedan") add(6, "سدان جادار، مناسب خانواده");
    else if (body === "hatch") add(-9);
  }
  if (prefs.has("travel")) {
    if (body === "suv" || body === "sedan") add(5, body === "suv" ? "مناسب سفر و جاده" : "سدان راحت برای سفر");
    if (auto) add(3);
  }
  if (prefs.has("work")) {
    if (has(c.fuel, "دوگانه", "گاز")) add(8, "دوگانه‌سوز، به‌صرفه برای کار");
    if (spec?.maintenance === "low") add(6);
    if (spec?.parts === "easy") add(5);
  }
  if (prefs.has("first")) {
    if (spec?.maintenance === "low") add(5);
    if (spec?.parts === "easy") add(4);
    if (spec?.resale === "high") add(4);
  }

  // اولویت‌ها (فقط وقتی داده‌اش ثبت شده)
  if (fuel != null) {
    const w = prefs.has("economy") || prefs.has("work") || prefs.has("city") ? 2 : 1;
    if (fuel <= 7.5) add(6 * w, `کم‌مصرف (حدود ${fa1(fuel)} لیتر در صد کیلومتر)`);
    else if (fuel <= 9) add(2 * w);
    else if (fuel > 10) add(-4 * w);
  }
  if (spec?.maintenance) {
    const w = prefs.has("maintenance") || prefs.has("work") || prefs.has("first") ? 2 : 1;
    if (spec.maintenance === "low") add(5 * w, "هزینه‌ی نگهداری کم");
    if (spec.maintenance === "high") add(-4 * w);
  }
  if (spec?.parts) {
    const w = prefs.has("maintenance") ? 2 : 1;
    if (spec.parts === "easy") add(3 * w, "قطعات فراوان و ارزان");
    if (spec.parts === "hard") add(-3 * w);
  }
  if (spec?.resale) {
    const w = prefs.has("resale") || prefs.has("first") ? 2 : 1;
    if (spec.resale === "high") add(4 * w, "نقدشوندگی بالا");
    if (spec.resale === "low") add(-4 * w);
  }
  if (prefs.has("comfort")) {
    if (auto) add(7, "گیربکس اتوماتیک");
    if ((spec?.features ?? "").length > 25) add(3, "امکانات رفاهی خوب");
  }
  if (prefs.has("safety") && spec?.safety) {
    if (has(spec.safety, "پایداری", "ESC", "ESP", "شش کیسه", "چند کیسه")) add(7, "امکانات ایمنی خوب");
    else if (has(spec.safety, "کیسه")) add(3);
  }

  // سن و کارکرد
  const jy = jalaliYear(c.year);
  if (jy) add(Math.max(0, Math.min(8, jy - (nowJalaliYear - 8))));
  if (has(c.condition, "صفر") || c.mileage_km === 0) add(prefs.has("new") ? 10 : 4, "صفر کیلومتر");
  else if (c.mileage_km != null && c.mileage_km < 30000) add(prefs.has("new") ? 7 : 3, "کم‌کارکرد");
  else if (c.mileage_km != null && c.mileage_km > 150000) add(-5);

  if (need.color && has(c.color, need.color)) add(6, `رنگ دلخواه شما (${c.color})`);
  if (need.payment_method && has(need.payment_method, "قسط", "اقساط") && c.installment) add(6, "فروش اقساطی دارد");
  if (c.status === "reserved") add(-8);

  const score = Math.round(50 + parts.reduce((s, [w]) => s + w, 0));
  const reasons = parts
    .filter(([w, r]) => r && w > 0)
    .sort((a, b) => b[0] - a[0])
    .map(([, r]) => r as string);
  // «داخل بودجه» همیشه اول اگر بود؛ حداکثر چهار دلیل
  const ordered = reasons.includes("داخل بودجه‌ی شما") ? ["داخل بودجه‌ی شما", ...reasons.filter((r) => r !== "داخل بودجه‌ی شما")] : reasons;
  if (parts.some(([, r]) => r === "کمی بالاتر از بودجه")) ordered.unshift("کمی بالاتر از بودجه");
  return { car: c, score, reasons: [...new Set(ordered)].slice(0, 4) };
}

/** بهترین گزینه‌ها؛ تا جای ممکن از مدل‌های متفاوت */
export function rankCars<T extends RankCar>(
  cars: T[],
  specs: Map<number, CarSpec>,
  need: Need,
  nowJalaliYear: number,
  limit = 3,
): Ranked<T>[] {
  const scored = cars
    .map((c) => scoreCar(c, specs.get(c.id), need, nowJalaliYear) as Ranked<T>)
    .sort((a, b) => b.score - a.score || (a.car.price_toman ?? 0) - (b.car.price_toman ?? 0));
  const picked: Ranked<T>[] = [];
  const seen = new Set<string>();
  for (const r of scored) {
    const key = normalizeFa(`${r.car.brand} ${r.car.model}`);
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(r);
    if (picked.length >= limit) return picked;
  }
  // اگر مدل متفاوت کم بود، از همان مدل‌ها با مشخصات دیگر
  for (const r of scored) {
    if (picked.length >= limit) break;
    if (!picked.includes(r)) picked.push(r);
  }
  return picked;
}

// ---------- مقایسه ----------

function title(c: RankCar) {
  return [c.brand, c.model, c.trim].filter(Boolean).join(" ");
}

/** تومان به شکل کوتاه گفتاری: «صد و پنجاه میلیون تومان» */
function tomanShort(n: number): string {
  return `${numberToWords(Math.round(n / 1e6) * 1e6)} تومان`;
}

/** تفاوت‌های قطعی خودروها (فقط از داده‌های ثبت‌شده) */
/** «الف، ب و ج» */
function faList(items: string[]): string {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join("، ")} و ${items[items.length - 1]}`;
}

function kmText(km: number): string {
  if (km <= 0) return "صفر کیلومتر";
  return km >= 1000 ? `${toFaDigits(Math.round(km / 1000))} هزار کیلومتر` : `${toFaDigits(km)} کیلومتر`;
}

export function compareFacts(cars: RankCar[], specs: Map<number, CarSpec>): string[] {
  const out: string[] = [];
  if (cars.length < 2) return out;
  // نام کوتاه (برند و مدل) اگر بین این خودروها یکتا باشد؛ وگرنه با تیپ
  const short = cars.map((c) => [c.brand, c.model].filter(Boolean).join(" "));
  const unique = new Set(short).size === short.length;
  const names = new Map(cars.map((c, i) => [c.id, unique ? short[i] : title(c)]));
  const n = (c: RankCar) => names.get(c.id)!;

  const priced = cars.filter((c) => c.price_toman);
  if (priced.length >= 2) {
    const sorted = [...priced].sort((a, b) => a.price_toman! - b.price_toman!);
    const [lo, hi] = [sorted[0], sorted[sorted.length - 1]];
    const diff = hi.price_toman! - lo.price_toman!;
    if (diff >= 1e6) out.push(`${n(lo)} حدود ${tomanShort(diff)} ارزان‌تر از ${n(hi)} است.`);
  }
  // سال و کارکرد: با دو خودرو «X نوتر از Y»، با بیشتر فهرست مقدار هر کدام (تا معلوم باشد در برابر کدام)
  const years = cars.filter((c) => jalaliYear(c.year));
  if (years.length >= 2) {
    const sorted = [...years].sort((a, b) => jalaliYear(b.year)! - jalaliYear(a.year)!);
    const [newest, oldest] = [sorted[0], sorted[sorted.length - 1]];
    if (jalaliYear(newest.year)! > jalaliYear(oldest.year)!) {
      out.push(
        sorted.length === 2
          ? `${n(newest)} نوتر از ${n(oldest)} است (مدل ${toFaDigits(newest.year!)} در برابر ${toFaDigits(oldest.year!)}).`
          : `سال ساخت: ${faList(sorted.map((c) => `${n(c)} مدل ${toFaDigits(c.year!)}`))}.`,
      );
    }
  }
  const km = cars.filter((c) => c.mileage_km != null);
  if (km.length >= 2) {
    const sorted = [...km].sort((a, b) => a.mileage_km! - b.mileage_km!);
    const [least, most] = [sorted[0], sorted[sorted.length - 1]];
    if (most.mileage_km! - least.mileage_km! >= 5000) {
      out.push(
        sorted.length === 2
          ? `${n(least)} کارکرد کمتری از ${n(most)} دارد (${kmText(least.mileage_km!)} در برابر ${kmText(most.mileage_km!)}).`
          : `کارکرد: ${faList(sorted.map((c) => `${n(c)} ${kmText(c.mileage_km!)}`))}.`,
      );
    }
  }
  const fuel = cars
    .map((c) => ({ c, f: specs.get(c.id)?.fuel_combined ?? specs.get(c.id)?.fuel_city ?? null }))
    .filter((x): x is { c: RankCar; f: number } => x.f != null);
  if (fuel.length >= 2) {
    const sorted = [...fuel].sort((a, b) => a.f - b.f);
    const d = sorted[sorted.length - 1].f - sorted[0].f;
    if (d >= 0.5) out.push(`${n(sorted[0].c)} حدود ${fa1(d)} لیتر در صد کیلومتر کم‌مصرف‌تر از ${n(sorted[sorted.length - 1].c)} است.`);
  }
  const maint = cars.filter((c) => specs.get(c.id)?.maintenance);
  if (maint.length >= 2 && new Set(maint.map((c) => specs.get(c.id)!.maintenance)).size > 1) {
    out.push(`هزینه‌ی نگهداری: ${maint.map((c) => `${n(c)} ${MAINTENANCE_FA[specs.get(c.id)!.maintenance!]}`).join("، ")}.`);
  }
  const resale = cars.filter((c) => specs.get(c.id)?.resale);
  if (resale.length >= 2 && new Set(resale.map((c) => specs.get(c.id)!.resale)).size > 1) {
    out.push(`نقدشوندگی: ${resale.map((c) => `${n(c)} ${RESALE_FA[specs.get(c.id)!.resale!]}`).join("، ")}.`);
  }
  const gears = new Set(cars.map((c) => (has(c.gearbox, "اتومات") ? "auto" : c.gearbox ? "manual" : null)).filter(Boolean));
  if (gears.size > 1) {
    out.push(`گیربکس: ${cars.map((c) => `${n(c)} ${c.gearbox ?? "نامشخص"}`).join("، ")}.`);
  }
  return out;
}
