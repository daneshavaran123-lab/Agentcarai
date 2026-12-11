// تشخیص گفتار ترکیبی: موتور اصلی، و برای موارد نامطمئن یا مبهم یک موتور دوم.
// نتیجه‌ی دو موتور با بانک نام خودروها مقایسه می‌شود؛ اگر هم‌نظر نبودند، نام‌ها «در انتظار تأیید مشتری» می‌مانند.

import { noteAiError } from "./ai-errors";
import { getAiSettings, getPrimaryStt, getSecondaryStt } from "./ai-services";
import { sttVocabulary, understandCarNames } from "./cars/names";
import type { CarUnderstanding } from "./cars/vocab";
import { normalizeFa } from "./persian";
import type { SttProvider } from "./providers/stt";

export type SttAttempt = { engine: string; name: string; text: string; ms: number; confidence?: number; error?: string };

export type SttReason = "error" | "empty" | "low_confidence" | "car_unclear" | "always";

export type SttDetail = {
  primary: SttAttempt;
  secondary?: SttAttempt;
  used: "primary" | "secondary";
  /** چرا موتور دوم هم بررسی کرد */
  reason?: SttReason;
  /** دو موتور درباره‌ی نام خودرو: هم‌نظر یا ناهم‌نظر */
  cars?: "agree" | "conflict";
  /** نام‌هایی که دو موتور متفاوت شنیدند (باید از مشتری پرسید) */
  conflictCars?: string[];
};

export type RecognizeOptions = {
  primary?: SttProvider | null;
  secondary?: SttProvider | null;
  mode?: "off" | "uncertain" | "always";
  minConfidence?: number;
};

/** نام خودروهایی که در متن پیدا شد، همراه با گزینه‌های احتمالی */
export function carCandidates(u: CarUnderstanding | null): { clean: Set<string>; maybe: Set<string> } {
  const clean = new Set<string>();
  const maybe = new Set<string>();
  for (const m of u?.matches ?? []) {
    if (m.alternatives?.length) m.alternatives.forEach((n) => maybe.add(n));
    else m.names.forEach((n) => clean.add(n));
  }
  for (const f of u?.fuzzy ?? []) f.near.forEach((n) => maybe.add(n));
  return { clean, maybe };
}

/** نام خودرو مبهم است یا فقط شبیه نام خودروست */
export function carUnclear(u: CarUnderstanding | null): boolean {
  return Boolean(u && (u.matches.some((m) => m.alternatives?.length) || u.fuzzy?.length));
}

async function attempt(eng: SttProvider, audio: Buffer, mime: string, filename: string | undefined, hints: { vocab: string[]; prompt: string }) {
  const t0 = Date.now();
  try {
    const r = await eng.transcribe(audio, mime, filename, hints);
    return { engine: eng.id, name: eng.name, text: r.text.trim(), confidence: r.confidence, ms: Date.now() - t0 } satisfies SttAttempt;
  } catch (e) {
    noteAiError("stt", e);
    return { engine: eng.id, name: eng.name, text: "", ms: Date.now() - t0, error: e instanceof Error ? e.message.slice(0, 300) : "خطا" };
  }
}

/**
 * تبدیل گفتار به متن با موتور اصلی و در صورت نیاز موتور دوم.
 * ms = زمانی که مشتری منتظر ماند (اگر دو موتور پشت سر هم اجرا شدند، مجموع)
 */
export async function recognize(
  audio: Buffer,
  mime: string,
  filename?: string,
  opts: RecognizeOptions = {},
): Promise<{ text: string; ms: number; detail: SttDetail }> {
  const settings = await getAiSettings();
  const primary = opts.primary !== undefined ? opts.primary : await getPrimaryStt();
  if (!primary) throw new Error("سرویس تبدیل گفتار به متن تنظیم نشده است");
  const secondary = opts.secondary !== undefined ? opts.secondary : await getSecondaryStt();
  const mode = opts.mode ?? settings.sttRecheck;
  const minConfidence = opts.minConfidence ?? settings.sttMinConfidence;
  const { names, prompt } = await sttVocabulary();
  const hints = { vocab: names, prompt };

  const t0 = Date.now();
  let p: SttAttempt;
  let s: SttAttempt | undefined;
  let reason: SttReason | undefined;
  if (secondary && mode === "always") {
    [p, s] = await Promise.all([attempt(primary, audio, mime, filename, hints), attempt(secondary, audio, mime, filename, hints)]);
    reason = "always";
  } else {
    p = await attempt(primary, audio, mime, filename, hints);
  }
  const pu = p.text ? await understandCarNames(p.text) : null;
  if (!reason) {
    if (p.error) reason = "error";
    else if (!p.text) reason = "empty";
    else if (p.confidence != null && p.confidence < minConfidence) reason = "low_confidence";
    else if (carUnclear(pu)) reason = "car_unclear";
  }
  if (!s && secondary && mode !== "off" && reason) s = await attempt(secondary, audio, mime, filename, hints);
  const ms = Date.now() - t0;

  const detail: SttDetail = { primary: p, used: "primary", ...(reason ? { reason } : {}) };
  if (!s) return { text: p.text, ms, detail };
  detail.secondary = s;
  if (!s.text) return { text: p.text, ms, detail };
  if (!p.text) {
    detail.used = "secondary";
    return { text: s.text, ms, detail };
  }

  const su = await understandCarNames(s.text);
  const a = carCandidates(pu);
  const b = carCandidates(su);
  const allA = new Set([...a.clean, ...a.maybe]);
  const allB = new Set([...b.clean, ...b.maybe]);
  if (allA.size || allB.size) {
    const shared = [...allB].filter((n) => allA.has(n));
    if (shared.length && (b.clean.size && [...b.clean].every((n) => allA.has(n)))) {
      // موتور دوم نامی را واضح شنید که موتور اول هم احتمال داده بود: همان پذیرفته می‌شود
      detail.cars = "agree";
      if (!a.clean.size || a.maybe.size) detail.used = "secondary";
    } else if (shared.length && a.clean.size && [...a.clean].every((n) => allB.has(n))) {
      detail.cars = "agree";
    } else {
      detail.cars = "conflict";
      detail.conflictCars = [...new Set([...allA, ...allB])].slice(0, 6);
    }
  } else if (reason === "low_confidence" && (s.confidence ?? 0) > (p.confidence ?? 0)) {
    detail.used = "secondary";
  }
  return { text: detail.used === "secondary" ? s.text : p.text, ms, detail };
}

/** برای مقایسه‌ی ساده‌ی دو متن در گزارش‌ها */
export function sameText(a: string, b: string): boolean {
  return normalizeFa(a).replace(/\s+/g, "") === normalizeFa(b).replace(/\s+/g, "");
}
