// آماده کردن متن پاسخ برای سرویس متن به گفتار
//
// سرویس‌های TTS عدد، کد لاتین مدل خودرو و شماره تلفن را یکسان نمی‌خوانند: «X55» را گاهی هجی انگلیسی
// می‌کنند یا جا می‌اندازند و «۰۹۱۵۱۲۳۴۵۶۷» را یک عدد بزرگ می‌خوانند. این تابع پیش از فرستادن، همه را
// همان‌طور می‌نویسد که یک فروشنده پشت تلفن می‌گوید. متنی که در گفت‌وگو نشان داده و ذخیره می‌شود دست نمی‌خورد.

import { LATIN_WORDS } from "./cars/spoken";
import { numberToWords, phoneToWords, timeToWords, toEnDigits } from "./persian";

const D = "[0-9۰-۹٠-٩]";
const num = (s: string) => Number(toEnDigits(s));

/** نام فارسی حروف لاتین، همان‌طور که در فارسی گفته می‌شود */
const LETTER: Record<string, string> = {
  a: "ای", b: "بی", c: "سی", d: "دی", e: "ای", f: "اف", g: "جی", h: "اچ", i: "آی", j: "جی", k: "کی", l: "ال", m: "ام",
  n: "ان", o: "او", p: "پی", q: "کیو", r: "آر", s: "اس", t: "تی", u: "یو", v: "وی", w: "دبلیو", x: "ایکس", y: "وای", z: "زد",
};

const JALALI_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

/** عدد ترتیبی: ۱ → یکم، ۳ → سوم، ۲۳ → بیست و سوم، ۳۰ → سی‌ام */
export function ordinalWords(n: number): string {
  const w = numberToWords(n);
  if (w.endsWith("سه")) return `${w.slice(0, -2)}سوم`;
  if (w.endsWith("سی")) return `${w}‌ام`;
  return `${w}م`;
}

const spell = (letters: string) => [...letters.toLowerCase()].map((ch) => LETTER[ch] ?? ch).join(" ");

/** کلمه‌ی لاتین: نام آشنا (Pro → پرو)، کد مدل (X55 → ایکس پنجاه و پنج) یا حروف بزرگ (XR → ایکس آر) */
function latinWord(word: string): string {
  const m = word.match(/^([A-Za-z]+)([0-9]*)$/);
  if (!m) return word;
  const [, letters, digits] = m;
  const known = LATIN_WORDS[letters.toLowerCase()];
  const head = known ?? (digits || letters.length <= 4 || letters === letters.toUpperCase() ? spell(letters) : null);
  if (head == null) return word; // کلمه‌ی انگلیسی ناآشنا: همان‌طور بماند
  return digits ? `${head} ${numberToWords(Number(digits))}` : head;
}

export function textForSpeech(text: string): string {
  let s = text;

  // شماره‌ی موبایل و ثابت، با فاصله یا خط تیره یا بدون آن: گروه‌گروه، مثل تکرار شماره پشت تلفن
  s = s.replace(new RegExp(`(?<!${D})[0۰٠](?:[\\s-]?${D}){10}(?!${D})`, "g"), (m) => {
    const d = toEnDigits(m).replace(/\D/g, "");
    return /^0\d{10}$/.test(d) ? phoneToWords(d) : m;
  });

  // تاریخ شمسی ۱۴۰۵/۰۹/۲۰ → بیستم آذر هزار و چهارصد و پنج
  s = s.replace(new RegExp(`(?<!${D})(1[34]\\d\\d|[۱١][۳۴٣٤]${D}{2})/(${D}{1,2})/(${D}{1,2})(?!${D})`, "g"), (m, y, mo, d) => {
    const month = JALALI_MONTHS[num(mo) - 1];
    return month && num(d) >= 1 && num(d) <= 31 ? `${ordinalWords(num(d))} ${month} ${numberToWords(num(y))}` : m;
  });

  // ساعت ۱۸:۳۰ → شش و نیم عصر
  s = s.replace(new RegExp(`(?<!${D})(${D}{1,2}):(${D}{2})(?!${D})`, "g"), (m, h, mi) =>
    num(h) <= 23 && num(mi) <= 59 ? timeToWords(`${num(h)}:${num(mi)}`) : m,
  );

  // کد لاتین مدل و کلمه‌های لاتین
  s = s.replace(/[A-Za-z]+[0-9]*(?![A-Za-z])/g, (w) => latinWord(w));

  // عدد با جداکننده‌ی هزارگان
  s = s.replace(new RegExp(`(?<!${D})${D}{1,3}(?:[,٬]${D}{3})+(?!${D})`, "g"), (m) => numberToWords(num(m.replace(/[,٬]/g, ""))));
  // اعشاری: ۲٫۵ → دو و نیم
  s = s.replace(new RegExp(`(?<!${D})(${D}+)[.٫](${D}+)(?!${D})`, "g"), (_m, a, b) =>
    toEnDigits(b) === "5" ? `${numberToWords(num(a))} و نیم` : `${numberToWords(num(a))} ممیز ${numberToWords(num(b))}`,
  );
  // بقیه‌ی عددها
  s = s.replace(new RegExp(`${D}+`, "g"), (m) => numberToWords(num(m)));

  s = s.replace(/\s*[%٪]/g, " درصد");
  return s.replace(/\s{2,}/g, " ").trim();
}
