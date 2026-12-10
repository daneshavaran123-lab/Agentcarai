// بارگذاری واژه‌نامه‌ی نام خودرو از دیتابیس (با کش کوتاه) و کمک‌تابع‌هایی که بقیه‌ی برنامه صدا می‌زند

import { q } from "../db";
import { getSetting } from "../settings";
import {
  buildVocab,
  parseCustomVocab,
  understandWith,
  vocabularyOf,
  type CarUnderstanding,
  type InventoryRow,
  type SttVocabulary,
  type Vocab,
} from "./vocab";

const TTL_MS = 15_000;
// روی globalThis: Next.js ممکن است این ماژول را برای اکشن‌ها و مسیرهای API جدا بارگذاری کند و
// پاک کردن کش بعد از ذخیره باید همه‌جا اثر کند
const store = globalThis as unknown as {
  carVocab?: { vocab: Vocab; at: number } | null;
  carVocabLoading?: Promise<Vocab> | null;
};

export type CarVocabSetting = { text: string };
export const CAR_VOCAB_KEY = "car_vocab";

export const getCarVocabSetting = () => getSetting<CarVocabSetting>(CAR_VOCAB_KEY, { text: "" });

async function loadVocab(): Promise<Vocab> {
  const [custom, rows] = await Promise.all([
    getCarVocabSetting().catch(() => ({ text: "" })),
    q<InventoryRow>(
      `SELECT brand, model, string_agg(DISTINCT NULLIF(trim(aliases), ''), '،') AS aliases
         FROM cars WHERE status <> 'hidden' GROUP BY brand, model ORDER BY brand, model LIMIT 3000`,
    ).catch((e) => {
      console.error("car vocab: inventory query failed", e);
      return [] as InventoryRow[];
    }),
  ]);
  return buildVocab(parseCustomVocab(custom.text), rows);
}

export async function getCarVocab(): Promise<Vocab> {
  const cached = store.carVocab;
  if (cached && Date.now() - cached.at < TTL_MS) return cached.vocab;
  if (!store.carVocabLoading) {
    const loading = loadVocab()
      .then((vocab) => {
        // اگر وسط بارگذاری کش پاک شد، نتیجه‌ی قدیمی ذخیره نشود
        if (store.carVocabLoading === loading) store.carVocab = { vocab, at: Date.now() };
        return vocab;
      })
      .finally(() => {
        if (store.carVocabLoading === loading) store.carVocabLoading = null;
      });
    store.carVocabLoading = loading;
  }
  return store.carVocabLoading;
}

/** بعد از ورود اکسل یا ذخیره‌ی نام‌ها صدا بزنید */
export function invalidateCarVocab() {
  store.carVocab = null;
  store.carVocabLoading = null;
}

/** متن مشتری را با نام درست خودروها برمی‌گرداند */
export async function understandCarNames(text: string): Promise<CarUnderstanding> {
  const none = { text, changed: false, matches: [], hints: [] };
  if (!text.trim()) return none;
  try {
    return understandWith(await getCarVocab(), text);
  } catch (e) {
    console.error("car name understanding failed", e);
    return none;
  }
}

/** عبارت جستجو («دویست و شیش») → نام قابل جستجو («پژو ۲۰۶») */
export async function resolveCarQuery(query: string): Promise<string> {
  return (await understandCarNames(query)).text;
}

/** نام خودروها برای سرویس تبدیل گفتار به متن (متن راهنما و فهرست کلمه‌های کلیدی) */
export async function sttVocabulary(): Promise<SttVocabulary> {
  const max = Number(process.env.STT_PROMPT_MAX_CHARS || 400) || 400;
  try {
    return vocabularyOf(await getCarVocab(), max);
  } catch (e) {
    console.error("stt vocabulary failed", e);
    return { names: [], prompt: "" };
  }
}
