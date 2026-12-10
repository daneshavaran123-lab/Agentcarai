// جمله‌های خواندنی برای ضبط نمونه‌ی آزمون: نام خودرو به شکل‌های گفتاری مختلف
// («سیتروئن C3» → «سی تری»، «سی سه»، «سیتروئن سی سه») کنار عدد، قیمت و شماره‌ی تلفن.

import { numberToWords, toEnDigits, toFaDigits } from "../persian";

const LETTER: Record<string, string> = {
  a: "آ", b: "بی", c: "سی", d: "دی", e: "ای", f: "اف", g: "جی", h: "اچ", i: "آی", j: "جی", k: "کی", l: "ال", m: "ام",
  n: "ان", o: "او", p: "پی", q: "کیو", r: "آر", s: "اس", t: "تی", u: "یو", v: "وی", w: "دبلیو", x: "ایکس", y: "وای", z: "زد",
};
const EN_NUM: Record<number, string> = { 1: "وان", 2: "تو", 3: "تری", 4: "فور", 5: "فایو", 6: "سیکس", 7: "سون", 8: "اِیت", 9: "ناین", 10: "تن" };

function readToken(tok: string, english: boolean): string {
  const t = toEnDigits(tok);
  const m = t.match(/^([A-Za-z]*)(\d*)([A-Za-z]*)$/);
  if (!m || (!m[1] && !m[2] && !m[3])) return tok;
  const letters = (s: string) => [...s.toLowerCase()].map((c) => LETTER[c] ?? c).join(" ");
  const num = m[2] ? Number(m[2]) : null;
  const numText = num == null ? "" : english && EN_NUM[num] ? EN_NUM[num] : numberToWords(num);
  return [letters(m[1]), numText, letters(m[3])].filter(Boolean).join(" ");
}

/** شکل‌های گفتاری یک نام: «سیتروئن C3» → [«سیتروئن سی سه»، «سی تری»، ...] */
export function spokenVariants(name: string, brand?: string): string[] {
  const toks = name.split(/\s+/).filter(Boolean);
  const fa = toks.map((t) => readToken(t, false)).join(" ");
  const en = toks.map((t) => readToken(t, true)).join(" ");
  const out = [fa, en];
  if (brand && name.startsWith(brand) && toks.length > 1) {
    const rest = toks.slice(brand.split(/\s+/).length);
    out.push(rest.map((t) => readToken(t, true)).join(" "), rest.map((t) => readToken(t, false)).join(" "));
  }
  return [...new Set(out.filter((x) => x && x !== name))];
}

const TEMPLATES = [
  "سلام، یه {car} می‌خواستم، قیمتش چنده؟",
  "{car} دارید؟",
  "ببخشید، {car} صفر موجود دارید یا فقط کارکرده؟",
  "من دنبال {car} هستم، بودجه‌م حدود {budget} میلیونه.",
  "می‌خوام {car}م رو معاوضه کنم.",
  "فردا ساعت {hour} میشه بیام {car} رو ببینم؟",
  "اگه {car} اومد خبرم کنید.",
  "{car} اتوماتیک چند؟",
  "قیمت {car} مدل {year} چنده؟",
  "یه {car} کم‌کارکرد می‌خوام، قسطی هم میدید؟",
];
const PLAIN = [
  "شماره‌ی من {phone} هست.",
  "اسمم {name} هست، برای پنجشنبه ساعت {hour} وقت می‌خوام.",
  "بودجه‌م تا {budget} میلیون تومنه، چی پیشنهاد می‌دید؟",
  "یه شاسی‌بلند خانوادگی می‌خوام، تا {budget} میلیون.",
];
const NAMES = ["رضا محمدی", "زهرا حسینی", "علی رضایی", "مریم احمدی", "حسین کریمی", "فاطمه موسوی"];

function rng(seed: number) {
  let t = seed >>> 0 || 1;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export type ScriptLine = { text: string; car: string | null; spoken: string | null };

/** جمله‌های ضبط؛ cars = نام کامل خودروها با برند */
export function readingScript(cars: { name: string; brand?: string }[], count = 30, seed = Date.now()): ScriptLine[] {
  const r = rng(seed);
  const pick = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const fill = (t: string) =>
    t
      .replace("{budget}", toFaDigits(pick([600, 800, 950, 1200, 1500, 2000, 2500])))
      .replace("{hour}", toFaDigits(pick([10, 11, 12, 4, 5, 6])))
      .replace("{year}", toFaDigits(pick([1400, 1401, 1402, 1403, 98, 99])))
      .replace("{phone}", toFaDigits(`09${pick(["12", "13", "15", "35", "01", "21"])}${Math.floor(1e6 + r() * 8.9e6)}`))
      .replace("{name}", pick(NAMES));
  const out: ScriptLine[] = [];
  for (let i = 0; i < count; i++) {
    if (!cars.length || i % 6 === 5) {
      out.push({ text: fill(pick(PLAIN)), car: null, spoken: null });
      continue;
    }
    const car = pick(cars);
    const variants = [car.name, ...spokenVariants(car.name, car.brand)];
    // نیمی از جمله‌ها با شکل گفتاری (برای تمرین تلفظ‌های مختلف)
    const spoken = r() < 0.65 ? pick(variants.slice(1).length ? variants.slice(1) : variants) : car.name;
    out.push({ text: fill(pick(TEMPLATES)).replace("{car}", spoken), car: car.name, spoken: spoken === car.name ? null : spoken });
  }
  return out;
}
