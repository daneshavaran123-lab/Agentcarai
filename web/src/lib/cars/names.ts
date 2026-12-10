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

/**
 * تلفظ تازه برای یک خودرو به «نام خودروها» اضافه می‌کند («سیتروئن C3 = سی تری»).
 * اگر خط آن خودرو هست، فقط تلفظ به آن خط اضافه می‌شود.
 */
export async function addPronunciation(name: string, alias: string): Promise<boolean> {
  const n = name.trim().replace(/[=\n]/g, " ").slice(0, 80);
  const a = alias.trim().replace(/[=\n،,]/g, " ").replace(/\s+/g, " ").slice(0, 80);
  if (!n || !a) return false;
  const { setSetting } = await import("../settings");
  const current = (await getCarVocabSetting()).text ?? "";
  const lines = current.split(/\r?\n/);
  const flat = (s: string) => s.trim().replace(/\s+/g, " ");
  const idx = lines.findIndex((l) => !l.trim().startsWith("#") && flat(l.split("=")[0]) === flat(n));
  if (idx >= 0) {
    const eq = lines[idx].indexOf("=");
    const rest = eq >= 0 ? lines[idx].slice(eq + 1) : "";
    const aliases = parseCustomVocab(lines[idx])[0]?.aliases ?? [];
    if (aliases.some((x) => flat(x) === a) || flat(n) === a) return false;
    lines[idx] = `${flat(n)} = ${[rest.trim(), a].filter(Boolean).join("، ")}`;
  } else {
    lines.push(`${n} = ${a}`);
  }
  await setSetting(CAR_VOCAB_KEY, { text: lines.join("\n").replace(/^\n+/, "") });
  invalidateCarVocab();
  return true;
}

/** نام همه‌ی خودروها (برای پیشنهاد در فرم‌های پنل) */
export async function carNameList(limit = 600): Promise<string[]> {
  try {
    const v = await getCarVocab();
    return [...new Set(v.entries.filter((e) => !e.brandOnly).map((e) => e.name))].slice(0, limit);
  } catch {
    return [];
  }
}
