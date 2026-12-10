// معیارهای آزمون گفتار: خطای حرف و کلمه، و مهم‌تر از همه درستی نام خودرو

import type { CarUnderstanding } from "../cars/vocab";
import { normalizeFa } from "../persian";

/** متن برای مقایسه: ارقام و حروف یکسان، بدون نشانه‌گذاری */
export function normText(s: string): string {
  return normalizeFa(s.replace(/[\u200c\u200d]/g, "")) // «می‌خوام» = «میخوام»
    .replace(/[.,،؛;:!?؟«»"'()\-_/…*]+/g, " ")
    .replace(/(^|\s)(ن?می) (?=\S)/g, "$1$2") // «می خوام» = «میخوام»
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein<T>(a: T[], b: T[]): number {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

/** خطای کلمه (WER) */
export function wer(ref: string, hyp: string): number | null {
  const r = normText(ref).split(" ").filter(Boolean);
  if (!r.length) return null;
  return levenshtein(r, normText(hyp).split(" ").filter(Boolean)) / r.length;
}

/** خطای حرف (CER) بدون فاصله: نیم‌فاصله و فاصله در فارسی یکدست نیست */
export function cer(ref: string, hyp: string): number | null {
  const r = [...normText(ref).replace(/\s/g, "")];
  if (!r.length) return null;
  return levenshtein(r, [...normText(hyp).replace(/\s/g, "")]) / r.length;
}

const key = (s: string) => normalizeFa(s).replace(/\s+/g, "");

export type CarOutcome =
  | "correct" // نام درست، بی‌ابهام
  | "asked" // مبهم بود؛ سیستم از مشتری می‌پرسد و گزینه‌ی درست بین گزینه‌هاست
  | "asked_wrong" // مبهم بود ولی گزینه‌ی درست بین گزینه‌ها نیست (مشتری «نه» می‌گوید)
  | "wrong" // نام اشتباه، بدون ابهام: خطرناک‌ترین حالت (پیش از بازخوانی و تأیید)
  | "missed"; // نام خودرو شنیده نشد

export type CarCheck = { outcome: CarOutcome; cars: string[]; maybe: string[] };

/** نتیجه‌ی تشخیص نام خودرو برای یک نمونه */
export function checkCar(
  expected: string,
  u: CarUnderstanding | null,
  extraMaybe: string[] = [],
): CarCheck {
  const cars: string[] = [];
  const maybe: string[] = [...extraMaybe];
  for (const m of u?.matches ?? []) {
    if (m.alternatives?.length) maybe.push(...m.alternatives);
    else cars.push(...m.names);
  }
  for (const f of u?.fuzzy ?? []) maybe.push(...f.near);
  const uniq = (xs: string[]) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);
  const c = uniq(cars);
  const mb = uniq(maybe);
  const e = key(expected);
  const inC = c.some((x) => key(x) === e);
  const inM = mb.some((x) => key(x) === e);
  let outcome: CarOutcome;
  if (mb.length) outcome = inM || inC ? "asked" : "asked_wrong";
  else if (inC) outcome = "correct";
  else if (c.length) outcome = "wrong";
  else outcome = "missed";
  return { outcome, cars: c, maybe: mb };
}

export function percentile(xs: number[], p: number): number | null {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = (v.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return v[lo] + (v[hi] - v[lo]) * (i - lo);
}
