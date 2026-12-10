// بررسی پاسخ دستیار پیش از ارسال: قیمتی که از ابزارها نیامده یا خودرویی که در موجودی نیست، گفته نشود.
// اگر پاسخ مشکل داشت، یک بار با توضیح مشکل دوباره ساخته می‌شود؛ اگر باز هم مشکل داشت،
// به جای آن پاسخ امن (ارجاع به کارشناس فروش) فرستاده می‌شود.

import { parseAmounts } from "../amounts";
import { q } from "../db";
import { normalizeFa } from "../persian";
import { understandCarNames } from "../cars/names";
import { CATALOG, MANUFACTURERS } from "../cars/catalog";
import { getAgentSettings, getShop } from "../settings";

export type GuardIssue = { kind: "price" | "car"; text: string };

/** کوچک‌ترین مبلغی که بررسی می‌شود (کارکرد، سال و هزینه‌های کوچک بررسی نمی‌شوند) */
const MIN_AMOUNT = 10_000_000;
/** اختلاف مجاز برای گرد کردن («حدود یک میلیارد و صد و پنجاه») */
const TOLERANCE = 0.025;

/** همه‌ی مبلغ‌های داخل نتیجه‌ی ابزارها (عدد خام و متن فارسی) */
export function amountsInJson(v: unknown, out: number[] = []): number[] {
  if (typeof v === "number") {
    if (v >= MIN_AMOUNT) out.push(v);
  } else if (typeof v === "string") {
    if (/(میلیارد|میلیون|ملیون|تومان|تومن|\d{7,})/.test(v)) out.push(...parseAmounts(v));
  } else if (Array.isArray(v)) v.forEach((x) => amountsInJson(x, out));
  else if (v && typeof v === "object") Object.values(v).forEach((x) => amountsInJson(x, out));
  return out;
}

/** مبلغ‌های مجاز + اختلاف دوبه‌دوی آن‌ها («صد میلیون ارزان‌تر»، «پنجاه میلیون زیر بودجه‌تون») */
export function allowedAmounts(base: number[]): number[] {
  const uniq = [...new Set(base.filter((n) => n >= MIN_AMOUNT).map((n) => Math.round(n)))].slice(0, 80);
  const out = new Set(uniq);
  for (let i = 0; i < uniq.length; i++)
    for (let j = i + 1; j < uniq.length; j++) {
      const d = Math.abs(uniq[i] - uniq[j]);
      if (d >= MIN_AMOUNT) out.add(d);
    }
  return [...out];
}

/** مبلغ‌هایی از پاسخ که با هیچ مبلغ مجازی نمی‌خواند */
export function unknownAmounts(reply: string, allowed: number[]): number[] {
  return parseAmounts(reply)
    .filter((n) => n >= MIN_AMOUNT)
    .filter((n) => !allowed.some((a) => Math.abs(a - n) <= Math.max(a, n) * TOLERANCE));
}

const NEGATION = ["نداریم", "موجود نیست", "موجود نداریم", "نیست", "تموم شده", "تمام شده", "فروش رفته", "فروخته شده", "نداشتیم", "ندارم", "نداره", "ندارد"].map(normalizeFa);

/** جمله‌ای از پاسخ که این کلمه در آن آمده، منفی است؟ («پراید فعلاً نداریم») */
export function inNegativeSentence(reply: string, phrase: string): boolean {
  const p = normalizeFa(phrase);
  return reply
    .split(/[.!؟?\n؛]+/)
    .map(normalizeFa)
    .filter((s) => s.includes(p))
    .some((s) => NEGATION.some((n) => s.includes(n)));
}

const BRAND_NAMES = new Set(
  [...MANUFACTURERS, ...CATALOG.flatMap((b) => [b.brand, ...(b.aliases ?? [])])].map(normalizeFa),
);

function wordsIn(haystack: string, name: string): boolean {
  const words = normalizeFa(name).split(" ").filter(Boolean);
  return words.length > 0 && words.every((w) => haystack.includes(w));
}

export type GuardFacts = { amounts: number[]; userText: string; stock: string[] };

/** داده‌هایی که پاسخ باید با آن‌ها بخواند: نتیجه‌ی ابزارها و حرف‌های مشتری در همین گفت‌وگو، و موجودی */
export async function loadGuardFacts(callId: string): Promise<GuardFacts> {
  const [rows, stock, shop, agent] = await Promise.all([
    q<{ role: string; content: string; tool_name: string | null; tool_result: unknown }>(
      "SELECT role, content, tool_name, tool_result FROM call_messages WHERE call_id = $1 AND role IN ('user', 'tool') ORDER BY id",
      [callId],
    ),
    q<{ search_text: string }>("SELECT search_text FROM cars WHERE status IN ('available', 'reserved')"),
    getShop(),
    getAgentSettings(),
  ]);
  const amounts: number[] = [];
  const userText: string[] = [];
  for (const r of rows) {
    if (r.role === "user") {
      userText.push(r.content);
      amounts.push(...parseAmounts(r.content));
    } else if (r.tool_name && r.tool_name !== "guard") amountsInJson(r.tool_result, amounts);
  }
  // شرایط اقساط و توضیحاتی که مدیر در تنظیمات نوشته
  for (const t of [shop.installmentTerms, shop.tradeIn, shop.extraInfo, agent.extraInstructions]) if (t) amounts.push(...parseAmounts(t));
  return { amounts: allowedAmounts(amounts), userText: normalizeFa(userText.join(" \n ")), stock: stock.map((s) => s.search_text) };
}

/** مشکل‌های پاسخ؛ خالی یعنی پاسخ درست است */
export async function checkReply(reply: string, facts: GuardFacts): Promise<GuardIssue[]> {
  const issues: GuardIssue[] = [];
  if (!reply.trim()) return issues;
  for (const n of unknownAmounts(reply, facts.amounts)) {
    issues.push({ kind: "price", text: n.toLocaleString("en-US") });
  }
  const u = await understandCarNames(reply);
  const seen = new Set<string>();
  for (const m of u.matches) {
    // فقط نام‌های قطعی: «سمند سورن» ← «سورن» قطعی است (کلمه‌های نام در متن آمده)؛
    // کلمه‌ای که فقط از نظر آوایی شبیه نام خودرو بود، نه
    if (m.names.length !== 1) continue;
    const name = m.names[0];
    if (m.changed && !wordsIn(normalizeFa(m.heard), name)) continue;
    const key = normalizeFa(name);
    if (seen.has(key) || BRAND_NAMES.has(key)) continue;
    seen.add(key);
    if (facts.stock.some((s) => wordsIn(s, name))) continue;
    if (wordsIn(facts.userText, name) || wordsIn(facts.userText, m.heard)) continue;
    if (inNegativeSentence(reply, m.heard)) continue;
    issues.push({ kind: "car", text: m.changed ? m.heard : name });
  }
  return issues;
}

/** توضیح مشکل برای ساختن دوباره‌ی پاسخ */
export function correctionNote(issues: GuardIssue[]): string {
  const prices = issues.filter((i) => i.kind === "price").map((i) => i.text);
  const cars = issues.filter((i) => i.kind === "car").map((i) => i.text);
  return [
    "[بررسی خودکار سیستم] پاسخ قبلی‌ات برای مشتری فرستاده نشد، چون:",
    prices.length ? `- مبلغ ${prices.join("، ")} تومان در نتیجه‌ی هیچ ابزاری در این گفت‌وگو نیامده.` : "",
    cars.length ? `- «${cars.join("»، «")}» در موجودی نمایشگاه نیست.` : "",
    "پاسخ را فقط با داده‌های ابزارها دوباره بنویس (اگر لازم است اول ابزار را صدا بزن). قیمت را فقط از price_text بگو و خودرویی که موجود نیست پیشنهاد نده. اگر اطلاعات کافی نداری، بگو کارشناس فروش دقیقش را می‌گوید و پیشنهاد تماس بده. این پیام را مشتری نمی‌بیند؛ به آن اشاره نکن.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** پاسخ امن وقتی پاسخ درست ساخته نشد */
export function safeReply(hasPhone: boolean): string {
  return hasPhone
    ? "برای اینکه اطلاعات دقیق و درست بهتون بدم، بهتره کارشناس فروشمون خودش بررسی کنه و باهاتون تماس بگیره. موافقید درخواستش رو ثبت کنم؟"
    : "برای اینکه اطلاعات دقیق و درست بهتون بدم، بهتره کارشناس فروشمون خودش بررسی کنه و باهاتون تماس بگیره. اگر موافقید، شماره‌ی موبایلتون رو بفرمایید.";
}
