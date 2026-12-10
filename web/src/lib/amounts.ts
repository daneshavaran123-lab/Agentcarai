// خواندن مبلغ‌ها از متن فارسی: «یک و نیم میلیارد»، «۸۰۰ میلیون تومان»، «۱٬۱۵۰٬۰۰۰٬۰۰۰ تومان»

import { normalizeFa } from "./persian";

export const NUM_WORDS: Record<string, number> = {
  یک: 1, دو: 2, سه: 3, چهار: 4, پنج: 5, شش: 6, شیش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10,
  یازده: 11, دوازده: 12, سیزده: 13, چهارده: 14, پانزده: 15, شانزده: 16, هفده: 17, هجده: 18, نوزده: 19,
  بیست: 20, سی: 30, چهل: 40, پنجاه: 50, شصت: 60, هفتاد: 70, هشتاد: 80, نود: 90,
  صد: 100, یکصد: 100, دویست: 200, سیصد: 300, چهارصد: 400, پانصد: 500, ششصد: 600, هفتصد: 700, هشتصد: 800, نهصد: 900,
  // شکل محاوره‌ای
  پونزده: 15, شونزده: 16, هیجده: 18, دویس: 200, دوویست: 200, پونصد: 500, شیشصد: 600, شیصد: 600,
  نیم: 0.5,
};

const AMOUNT_SCALES: Record<string, number> = { میلیارد: 1e9, ملیارد: 1e9, میلیون: 1e6, ملیون: 1e6, هزار: 1e3 };

/** «یک و نیم میلیارد»، «۸۰۰ میلیون»، «تا دو میلیارد و پونصد» → عدد تومان */
export function parseAmounts(text: string): number[] {
  const prepared = text
    // شماره‌ی موبایل مبلغ نیست
    .replace(/(?:\+?98|0|۰)?[9۹][\d۰-۹]{9}/g, " ")
    // جداکننده‌ی هزارگان و ممیز فارسی
    .replace(/([\d۰-۹])[,٬،](?=[\d۰-۹]{3})/g, "$1")
    .replace(/([\d۰-۹])[٫/]([\d۰-۹])/g, "$1.$2")
    // «میلیاردو» / «۲میلیون»
    .replace(/([\d۰-۹])(میلیارد|میلیون|ملیون|هزار)/g, "$1 $2");
  const tokens = normalizeFa(prepared)
    .replace(/[.،,؛:!؟?()«»"]+(?=\s|$)/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const out: number[] = [];
  let total = 0; // جمع بخش‌هایی که واحد گرفته‌اند
  let cur = 0; // عدد در حال خواندن، هنوز بدون واحد
  let lastScale = 0;
  const flush = (currency = false) => {
    if (lastScale) {
      // «دو میلیارد و پونصد» → پونصد میلیون
      const tail = cur ? cur * (cur < 1 ? lastScale : lastScale >= 1e6 ? lastScale / 1000 : 1) : 0;
      out.push(Math.round(total + tail));
    } else if ((currency && cur >= 1e6) || cur >= 1e7) out.push(Math.round(cur));
    total = cur = lastScale = 0;
  };
  for (const raw of tokens) {
    // محاوره‌ای: «میلیارده»، «میلیونی»، «تومنه»
    const tok = raw.replace(/^(میلیارد|ملیارد|میلیون|ملیون|هزار|تومان|تومن)(ه|ی|و|یه)$/, "$1");
    if (tok === "و") continue;
    if (/^\d+(\.\d+)?$/.test(tok)) cur += Number(tok);
    else if (tok in NUM_WORDS) cur += NUM_WORDS[tok];
    else if (tok in AMOUNT_SCALES) {
      const scale = AMOUNT_SCALES[tok];
      if (lastScale && scale > lastScale) {
        // «یک و نیم میلیارد»: همه‌ی قبلی‌ها ضرب در واحد بزرگ‌تر
        total = (total / lastScale + cur) * scale;
      } else total += (cur || 1) * scale;
      cur = 0;
      lastScale = scale;
    } else if (tok === "تومان" || tok === "تومن") flush(true);
    else if (cur || lastScale) flush();
  }
  if (cur || lastScale) flush();
  return out.filter((n) => n > 0);
}
