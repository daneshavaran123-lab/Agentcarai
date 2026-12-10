// ابزار پایه برای فهم نام خودرو در متن گفتاری (خروجی تبدیل گفتار به متن)
//
// هر کلمه به یک «کلید» تبدیل می‌شود تا شکل‌های مختلف یک نام یکی شوند:
//   «دویست و شیش» / «دویست شش» / «۲۰۶» / «206»   → N:206
//   «اس» / «S»  و  «سی» / «C»                     → L:s  /  L:c
//   «طیبا» / «تیبا» ، «کوئیک» / «کوییک» / «کویک»   → یک کلید آوایی

import { toEnDigits } from "../persian";

export type Token = {
  start: number; // جای کلمه در متن اصلی
  end: number;
  raw: string;
  keys: string[]; // کلید اصلی و کلیدهای جایگزین (بدون پسوند)
  alt?: string[]; // کلیدی که فقط وسط نام پذیرفته می‌شود («سون» در «تیگو سون» = ۷)
  andBefore?: boolean; // قبلش «و» بوده («۴۰۵ و ۲۰۶»)
  num?: number;
  letter?: boolean;
  persian?: string; // شکل آوایی کلمه‌ی فارسی (برای جستجوی تقریبی)
};

// ---------- عددهای گفتاری ----------

const NUMBER_WORDS: Record<string, number> = {
  صفر: 0, یک: 1, دو: 2, سه: 3, چهار: 4, چار: 4, پنج: 5, شش: 6, شیش: 6, هفت: 7, هف: 7, هشت: 8, هش: 8, نه: 9,
  ده: 10, یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, چارده: 14, پانزده: 15, پونزده: 15, شانزده: 16, شونزده: 16,
  هفده: 17, هیفده: 17, هجده: 18, هیجده: 18, نوزده: 19,
  بیست: 20, سی: 30, چهل: 40, چل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
  صد: 100, یکصد: 100, دویست: 200, دویس: 200, سیصد: 300, چهارصد: 400, چارصد: 400, پانصد: 500, پونصد: 500,
  ششصد: 600, شیشصد: 600, شیصد: 600, هفتصد: 700, هفصد: 700, هشتصد: 800, هشصد: 800, نهصد: 900,
  هزار: 1000,
};

// عدد انگلیسی بعد از حرف لاتین: «اس فایو» = S5 ، «تیگو سون» = Tiggo 7
const ENGLISH_NUMBERS: Record<string, number> = {
  وان: 1, تو: 2, تری: 3, ثری: 3, فور: 4, فایو: 5, سیکس: 6, سون: 7, سِوِن: 7, ایت: 8, ناین: 9, تن: 10,
};
// این‌ها کلمه‌ی رایج فارسی هم هستند («تو»، «وان»، «تن»)؛ فقط بعد از حرف لاتین عدد حساب می‌شوند
const AMBIGUOUS_ENGLISH = new Set(["وان", "تو", "تن"]);

function magnitude(v: number): number {
  if (v >= 1000) return 4;
  if (v >= 100) return 3;
  if (v >= 20) return 2;
  return 1; // یکان و ۱۰ تا ۱۹
}

// ---------- حروف لاتین ----------

/** نام فارسی حروف لاتین، همان‌طور که تبدیل گفتار به متن می‌نویسد */
const LETTER_NAMES: Record<string, string> = {
  ای: "a", ایی: "a", بی: "b", سی: "c", دی: "d", اف: "f", جی: "g", جِی: "g", اچ: "h", ایچ: "h",
  کی: "k", کِی: "k", ال: "l", ام: "m", ان: "n", او: "o", پی: "p", کیو: "q", ار: "r", آر: "r", اس: "s",
  تی: "t", یو: "u", وی: "v", دبلیو: "w", دابلیو: "w", ایکس: "x", اکس: "x", وای: "y", زد: "z", زی: "z",
};

// حروف هم‌صدا در فارسی (A ، E و I هر سه «ای» خوانده می‌شوند؛ G و J هر دو «جی»)
const LATIN_CLASS: Record<string, string> = { a: "a", e: "a", i: "a", j: "g" };
const latinLetterKey = (ch: string) => `L:${LATIN_CLASS[ch] ?? ch}`;

/** کلمه‌های لاتینی که نام خودرو هستند (STT گاهی لاتین می‌نویسد) */
export const LATIN_WORDS: Record<string, string> = {
  peugeot: "پژو", pars: "پارس", samand: "سمند", dena: "دنا", tara: "تارا", rana: "رانا", pride: "پراید",
  tiba: "تیبا", saina: "ساینا", quick: "کوییک", shahin: "شاهین", tiggo: "تیگو", arrizo: "آریزو", fownix: "فونیکس",
  chery: "چری", jac: "جک", haima: "هایما", changan: "چانگان", brilliance: "برلیانس", lifan: "لیفان", geely: "جیلی",
  toyota: "تویوتا", camry: "کمری", corolla: "کرولا", prado: "پرادو", yaris: "یاریس", hyundai: "هیوندای",
  tucson: "توسان", sonata: "سوناتا", elantra: "النترا", santafe: "سانتافه", accent: "اکسنت", azera: "آزرا",
  kia: "کیا", cerato: "سراتو", sportage: "اسپورتیج", sorento: "سورنتو", optima: "اپتیما", rio: "ریو",
  renault: "رنو", sandero: "ساندرو", tondar: "تندر", megane: "مگان", duster: "داستر", koleos: "کولیوس",
  nissan: "نیسان", qashqai: "قشقایی", maxima: "ماکسیما", mazda: "مزدا", benz: "بنز", mercedes: "مرسدس",
  lexus: "لکسوس", honda: "هوندا", civic: "سیویک", accord: "آکورد", suzuki: "سوزوکی", vitara: "ویتارا",
  mitsubishi: "میتسوبیشی", lancer: "لنسر", dignity: "دیگنیتی", fidelity: "فیدلیتی", haval: "هاوال",
  dongfeng: "دانگ فنگ", jetour: "جتور", lamari: "لاماری", eama: "ایما", besturn: "بسترن", porsche: "پورشه",
  uni: "یونی", pro: "پرو", plus: "پلاس", turbo: "توربو", max: "مکس", cross: "کراس", sport: "اسپرت", new: "نیو",
  premium: "پریمیوم", hybrid: "هیبرید", auto: "اتو", step: "استپ", way: "وی", stepway: "استپ وی",
};

// ---------- کلید آوایی کلمه‌ی فارسی ----------

const SAME_SOUND: Record<string, string> = {
  ط: "ت", ص: "س", ث: "س", ذ: "ز", ض: "ز", ظ: "ز", ح: "ه", ع: "ا", ء: "", ئ: "ی", أ: "ا", إ: "ا", آ: "ا",
  ؤ: "و", غ: "ق", ى: "ی", ي: "ی", ك: "ک", ة: "ه", ۀ: "ه",
};
const DIACRITICS = /[ً-ٰٟـ]/g;

/** شکل آوایی: حروف هم‌صدا یکی، اعراب حذف، حرف تکراری یکی («کوییک» = «کوئیک» = «کویک») */
export function phonetic(word: string): string {
  const s = [...word.replace(DIACRITICS, "").toLowerCase()].map((ch) => SAME_SOUND[ch] ?? ch).join("");
  return s.replace(/(\D)\1+/g, "$1");
}

// پسوندهای رایج گفتاری: پژوی، پرایدم، تیباست، شاهینو، دناپلاسه، ۲۰۶‌ها
const SUFFIXES = ["هایی", "های", "ها", "تون", "شون", "مون", "یی", "ست", "رو", "ی", "م", "ت", "ش", "و", "ه", "ا"];

function wordKeys(word: string): string[] {
  const p = phonetic(word);
  const keys = [`P:${p}`];
  for (const s of SUFFIXES) if (p.length - s.length >= 3 && p.endsWith(s)) keys.push(`P:${p.slice(0, -s.length)}`);
  return keys;
}

// ---------- تقسیم متن به کلمه ----------

const DIGITS = "0-9۰-۹٠-٩";
const TOKEN_RE = new RegExp(
  `[${DIGITS}]+|[A-Za-z]+|[^\\s\\u200c\\u200d${DIGITS}A-Za-z.,!?؟،؛:;()\\[\\]{}"'«»\\-_/\\\\+*=<>|@#$%^&~\`…]+`,
  "g",
);

type RawTok = { start: number; end: number; raw: string };

function rawTokens(text: string): RawTok[] {
  const out: RawTok[] = [];
  for (const m of text.matchAll(TOKEN_RE)) out.push({ start: m.index!, end: m.index! + m[0].length, raw: m[0] });
  return out;
}

const normWord = (w: string) => phonetic(toEnDigits(w));

const bare = (w: string) => w.replace(DIACRITICS, "").replace(/آ/g, "ا");
const numberWord = (w: string): number | undefined => NUMBER_WORDS[bare(w)];
const letterName = (w: string): string | undefined => LETTER_NAMES[bare(w)];

// بعد از این کلمه‌ها «سی سه» عدد ۳۳ است («سی سه میلیون»، «سی سه سالمه»)
const UNIT_WORDS = ["میلیون", "ملیون", "میلیارد", "ملیارد", "تومن", "تومان", "سال", "روز", "ماه", "دقیقه", "ثانیه", "ساعت", "درصد", "کیلو", "متر", "سانت", "نفر", "قسط"];
const UNIT_EXACT = new Set(["تا", "بار", "هزار"]);

/** «سی سه» فقط وقتی حرف C و عدد ۳ است که عددی قبل یا بعدش نیاید (شماره تلفن، قیمت) */
function letterDigitOk(out: Token[], raw: RawTok[], next: number): boolean {
  const prev = out[out.length - 1];
  if (prev && prev.num !== undefined && !prev.letter) return false;
  const after = raw[next] ? bare(raw[next].raw) : "";
  if (!after) return true;
  if (/^[0-9۰-۹٠-٩]/.test(after) || numberWord(after) !== undefined || numberWithSuffix(after) !== undefined) return false;
  if (after === "و") return false;
  if (UNIT_EXACT.has(after) || UNIT_WORDS.some((u) => after.startsWith(u))) return false;
  return true;
}

/** «یکه» = یک، «شیشه» = شیش، «پنجاس» = پنجاه (است) */
function numberWithSuffix(w: string): number | undefined {
  const b = bare(w);
  for (const stem of [b.replace(/ه$/, ""), b.replace(/ست$/, ""), b.replace(/س$/, "ه")]) {
    if (stem !== b && NUMBER_WORDS[stem] !== undefined) return NUMBER_WORDS[stem];
  }
}

/**
 * متن را به کلمه‌های کلیددار تبدیل می‌کند. «و» بین عددها جزو عدد است و «و»های دیگر حذف می‌شوند.
 * عددهای چندکلمه‌ای یکی می‌شوند: «دویست و شش» → یک کلمه با N:206
 */
export function tokenize(text: string): Token[] {
  const raw = rawTokens(text);
  const out: Token[] = [];
  let and = false;
  const push = (t: Token) => {
    if (and) t.andBefore = true;
    and = false;
    out.push(t);
  };
  let i = 0;
  while (i < raw.length) {
    const t = raw[i];
    const w = t.raw;

    // عدد با رقم
    if (/^[0-9۰-۹٠-٩]+$/.test(w)) {
      const n = Number(toEnDigits(w));
      push({ ...t, keys: [`N:${n}`], num: n });
      i++;
      continue;
    }

    // لاتین: کلمه‌ی شناخته‌شده، یا حروف جدا (CS ، ix ، MVM)
    if (/^[A-Za-z]+$/.test(w)) {
      const lower = w.toLowerCase();
      const fa = LATIN_WORDS[lower];
      if (fa) {
        fa.split(" ").forEach((part) => push({ ...t, keys: wordKeys(part), persian: phonetic(part) }));
      } else if (lower.length <= 4 || w === w.toUpperCase()) {
        for (const ch of lower) push({ ...t, keys: [latinLetterKey(ch)], letter: true });
      } else {
        push({ ...t, keys: [`W:${lower}`] });
      }
      i++;
      continue;
    }

    // عدد گفتاری: یک یا چند کلمه، با «و» یا بدون آن، از بزرگ به کوچک
    const first = numberWord(w);
    if (first !== undefined) {
      let total = 0;
      let group = first;
      let lastMag = magnitude(first);
      let j = i + 1;
      let end = t.end;
      while (j < raw.length) {
        let next = raw[j].raw;
        let step = 1;
        if (next === "و" && j + 1 < raw.length) {
          next = raw[j + 1].raw;
          step = 2;
        } else if (next.startsWith("و") && numberWord(next.slice(1)) !== undefined) {
          next = next.slice(1); // «دویست‌وشش»
        }
        let v = numberWord(next);
        // «صد و سی و یکه»، «دویست و شیشه»: پسوند گفتاری فقط وسط عدد پذیرفته می‌شود (نه «شیشه» تنها)
        let last = false;
        if (v === undefined) {
          v = numberWithSuffix(next);
          last = true;
        }
        if (v === undefined) break;
        const mag = magnitude(v);
        if (v === 1000) {
          group = (group || 1) * 1000;
          total += group;
          group = 0;
          lastMag = 4;
        } else if (mag < lastMag || (lastMag === 4 && mag <= 3)) {
          group += v;
          lastMag = mag;
        } else break;
        end = raw[j + step - 1].end;
        j += step;
        if (last) break;
      }
      // «سی سه»، «سی چهار» (بدون «و») می‌تواند نام مدل باشد (C3، C4)؛ اگر کنار عدد یا واحد نیست، حرف + رقم خوانده می‌شود.
      // اگر خودرویی با این نام نباشد متن دست نمی‌خورد، و چون C3 چند خودرو است، منشی از مشتری می‌پرسد.
      if (j === i + 2 && bare(w) === "سی" && !raw[i + 1].raw.startsWith("و") && group > 30 && group < 40 && letterDigitOk(out, raw, j)) {
        push({ ...t, keys: ["N:30"], num: 30, letter: true });
        const d = raw[i + 1];
        push({ ...d, keys: [`N:${group - 30}`], num: group - 30 });
        i = j;
        continue;
      }
      const n = total + group;
      const tok: Token = { start: t.start, end, raw: text.slice(t.start, end), keys: [`N:${n}`], num: n };
      // «سی» تنها هم ۳۰ است هم حرف C («سی اس سی و پنج» = CS35)؛ عدد انگلیسی بعدش هم پذیرفته می‌شود
      if (j === i + 1 && bare(w) === "سی") tok.letter = true;
      push(tok);
      i = j;
      continue;
    }

    // «و» تنها (حرف ربط) کلید ندارد
    if (w === "و") {
      and = true;
      i++;
      continue;
    }

    // نام حرف لاتین: «اس»، «ایکس»، «آی»
    const letter = letterName(w);
    if (letter) {
      push({ ...t, keys: [latinLetterKey(letter), ...wordKeys(w)], letter: true, persian: normWord(w) });
      i++;
      continue;
    }

    // عدد انگلیسی بعد از حرف: «اس فایو»
    const prev = out[out.length - 1];
    const en = ENGLISH_NUMBERS[bare(w)];
    if (en !== undefined && prev?.letter) {
      push({ ...t, keys: [`N:${en}`], num: en });
      i++;
      continue;
    }

    const tok: Token = { ...t, keys: wordKeys(w), persian: normWord(w) };
    // «تیگو سون پرو»، «مزدا تری»: وسط نام، عدد هم حساب می‌شود
    if (en !== undefined && !AMBIGUOUS_ENGLISH.has(bare(w))) tok.alt = [`N:${en}`];
    push(tok);
    i++;
  }
  return out;
}

/** شکل یکسان کلید برای مقایسه («سی» هم عدد ۳۰ است هم حرف C) */
export function canonKey(k: string): string {
  return k === "N:30" ? "L:c" : k;
}

/** کلمه‌ی فارسی بدون اعراب، با «ا» به جای «آ» */
export { bare as bareWord };

/** فاصله‌ی ویرایشی (برای تشخیص تقریبی) */
export function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
