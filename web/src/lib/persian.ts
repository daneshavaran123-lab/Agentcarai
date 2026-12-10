// ابزارهای متن و عدد فارسی

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** ارقام فارسی و عربی را به لاتین تبدیل می‌کند */
export function toEnDigits(s: string): string {
  return s.replace(/[۰-۹٠-٩]/g, (d) => {
    const i = FA_DIGITS.indexOf(d);
    return String(i >= 0 ? i : AR_DIGITS.indexOf(d));
  });
}

/** ارقام لاتین را به فارسی تبدیل می‌کند */
export function toFaDigits(s: string | number): string {
  return String(s).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

/** همان نرمال‌سازی تابع normalize_fa در دیتابیس */
export function normalizeFa(s: string | null | undefined): string {
  return toEnDigits(s ?? "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/آ/g, "ا")
    .replace(/[‌‍]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه"];
const TEENS = ["ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = ["", "صد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
const SCALES = ["", "هزار", "میلیون", "میلیارد", "هزار میلیارد"];

function threeDigits(n: number): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest >= 10 && rest < 20) parts.push(TEENS[rest - 10]);
  else {
    const t = Math.floor(rest / 10);
    const o = rest % 10;
    if (t) parts.push(TENS[t]);
    if (o) parts.push(ONES[o]);
  }
  return parts.join(" و ");
}

/** عدد صحیح را به حروف فارسی تبدیل می‌کند: 1150 → «یک هزار و صد و پنجاه» */
export function numberToWords(num: number): string {
  if (!Number.isFinite(num)) return "";
  let n = Math.round(Math.abs(num));
  if (n === 0) return "صفر";
  const groups: string[] = [];
  let i = 0;
  while (n > 0 && i < SCALES.length) {
    const g = n % 1000;
    if (g) {
      let words = threeDigits(g);
      // «یک هزار» را «هزار» می‌گوییم
      if (i === 1 && g === 1) words = "";
      groups.unshift([words, SCALES[i]].filter(Boolean).join(" "));
    }
    n = Math.floor(n / 1000);
    i++;
  }
  return (num < 0 ? "منفی " : "") + groups.join(" و ");
}

/** قیمت تومانی برای گفتن با صدا: «یک میلیارد و صد و پنجاه میلیون تومان» */
export function tomanToWords(toman: number | null | undefined): string {
  if (toman == null || !Number.isFinite(toman) || toman <= 0) return "قیمت اعلام نشده";
  return `${numberToWords(toman)} تومان`;
}

/** قیمت برای نمایش: «۱٬۱۵۰٬۰۰۰٬۰۰۰ تومان» */
export function formatToman(toman: number | null | undefined): string {
  if (toman == null || !Number.isFinite(toman)) return "—";
  return `${toman.toLocaleString("fa-IR")} تومان`;
}

/** کارکرد برای گفتن: «صفر کیلومتر» یا «چهل و پنج هزار کیلومتر» */
export function mileageToWords(km: number | null | undefined): string {
  if (km == null) return "کارکرد نامشخص";
  if (km <= 0) return "صفر کیلومتر";
  return `${numberToWords(km)} کیلومتر`;
}

/** شماره را به شکل استاندارد 09xxxxxxxxx (موبایل) یا 0xxxxxxxxxx (ثابت) برمی‌گرداند */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = toEnDigits(raw).replace(/\D/g, "");
  if (d.startsWith("0098")) d = "0" + d.slice(4);
  else if (d.startsWith("98") && d.length === 12) d = "0" + d.slice(2);
  else if (d.length === 10 && d.startsWith("9")) d = "0" + d;
  if (/^09\d{9}$/.test(d)) return d;
  if (/^0[1-8]\d{9}$/.test(d)) return d;
  return null;
}

/** شماره را برای تکرار با صدا گروه‌بندی می‌کند: «صفر نهصد و دوازده، سیصد و چهل و پنج، ...» */
export function phoneToWords(phone: string): string {
  const d = toEnDigits(phone).replace(/\D/g, "");
  // موبایل: ۰۹۱۵ ۱۲۳ ۴۵ ۶۷ · ثابت: ۰۵۱ ۳۸ ۴۰ ۰۰ ۰۰ (کد شهر، بعد دوتا دوتا)
  const groups =
    d.length === 11 && d.startsWith("09")
      ? [d.slice(0, 4), d.slice(4, 7), d.slice(7, 9), d.slice(9)]
      : d.length === 11
        ? [d.slice(0, 3), ...(d.slice(3).match(/.{2}/g) ?? [])]
        : d.match(/.{1,3}/g) ?? [];
  return groups
    .map((g) => {
      const lead = g.match(/^0+/)?.[0].length ?? 0;
      const zeros = Array(lead).fill("صفر");
      const rest = g.slice(lead);
      return [...zeros, rest ? numberToWords(Number(rest)) : ""].filter(Boolean).join(" ");
    })
    .join("، ");
}

/** شماره را برای نمایش با ارقام فارسی نشان می‌دهد */
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "—";
  const d = toEnDigits(phone);
  if (d.length === 11) return toFaDigits(`${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`);
  return toFaDigits(d);
}

/** متن پاسخ را برای پخش صوتی تمیز می‌کند (حذف مارک‌داون، ایموجی و ...) */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`>|]/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/^\s*\d+[.)]\s+/gm, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s*\n+\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** پاسخ گفت‌وگوی متنی: نشانه‌های مارک‌داون و کد حذف می‌شود ولی خط‌ها می‌ماند */
export function cleanForChat(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[*_#`>|]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** خلاصه‌ی ساعت برای گفتن: 10:30 → «ده و نیم صبح» */
export function timeToWords(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  let period: string;
  if (h < 12) period = "صبح";
  else if (h < 14) period = "ظهر";
  else if (h < 17) period = "بعدازظهر";
  else if (h < 19) period = "عصر";
  else period = "شب";
  const h12 = h > 12 ? h - 12 : h;
  let minutes = "";
  if (m === 30) minutes = " و نیم";
  else if (m === 15) minutes = " و ربع";
  else if (m === 45) minutes = " و چهل و پنج دقیقه";
  else if (m > 0) minutes = ` و ${numberToWords(m)} دقیقه`;
  return `${numberToWords(h12)}${minutes} ${period}`;
}
