// تأیید پیش از ثبت
//
// هیچ اطلاعات مهمی بدون «بله»ی مشتری ثبت نمی‌شود:
//   - نام خودرویی که مبهم شنیده شد («اس فایو»: هایما یا جک؟)، یا دو موتور گفتار متفاوت شنیدند
//   - در گفت‌وگوی صوتی: نام خودرو، شماره‌ی موبایلی که از گفتار شنیده شد (نه شماره‌ی خود تماس) و روز و ساعت بازدید
//
// ابزار ثبت اول needs_confirmation برمی‌گرداند و درخواست را «در انتظار» نگه می‌دارد. دستیار خلاصه را می‌خواند
// و می‌پرسد «درسته؟». اگر مشتری در نوبت بعد «بله» گفت، همان درخواست خودکار و دقیقاً با همان اطلاعات ثبت
// می‌شود؛ هر جواب دیگری درخواست را لغو می‌کند تا مدل با اطلاعات اصلاح‌شده دوباره بپرسد.
// در گفت‌وگوی متنی، شماره و ساعت را خود مشتری تایپ کرده و فقط نام خودروی مبهم پرسیده می‌شود.

import { q, q1 } from "../db";
import { understandCarNames } from "../cars/names";
import type { CarUnderstanding } from "../cars/vocab";
import { jalaliDate, tehranToDate } from "../calendar";
import { APPT_KIND, type Channel } from "../labels";
import { normalizeFa, normalizePhone, phoneToWords, timeToWords, toEnDigits } from "../persian";
import type { SttDetail } from "../stt-hybrid";

export type Facts = { cars?: string[]; phone?: string; when?: string };

export type PendingAction = {
  tool: string;
  args: Record<string, unknown>;
  facts: Facts;
  ask: string;
  reasons: string[];
};

export type ConfirmState = {
  /** نام‌هایی که هنوز معلوم نیست کدام منظور است */
  open?: { heard: string; options: string[] }[];
  cars_ok?: string[];
  phones_ok?: string[];
  when_ok?: string[];
  pending?: PendingAction | null;
};

type Ctx = { callId: string; channel: Channel; callerNumber: string | null; confirmed?: boolean; spoken?: boolean };

const key = (s: string) => normalizeFa(s).replace(/\s+/g, "");
const has = (list: string[] | undefined, v: string) => (list ?? []).some((x) => key(x) === key(v));
const uniq = (xs: string[]) => xs.filter((x, i) => xs.findIndex((y) => key(y) === key(x)) === i);

export function confirmOf(state: Record<string, unknown> | null | undefined): ConfirmState {
  const c = state?.confirm;
  return c && typeof c === "object" ? (c as ConfirmState) : {};
}

async function loadConfirm(callId: string): Promise<ConfirmState> {
  const row = await q1<{ state: Record<string, unknown> | null }>("SELECT state FROM calls WHERE id = $1", [callId]);
  return confirmOf(row?.state);
}

async function saveConfirm(callId: string, c: ConfirmState) {
  await q(`UPDATE calls SET state = jsonb_set(COALESCE(state, '{}'::jsonb), '{confirm}', $2::jsonb) WHERE id = $1`, [
    callId,
    JSON.stringify(c),
  ]);
}

/** اطلاعات تأییدشده را ثبت و گروه‌های مبهمِ حل‌شده را می‌بندد */
function markOk(c: ConfirmState, facts: Facts): ConfirmState {
  const cars = facts.cars ?? [];
  return {
    ...c,
    cars_ok: uniq([...(c.cars_ok ?? []), ...cars]).slice(-10),
    phones_ok: facts.phone ? uniq([...(c.phones_ok ?? []), facts.phone]).slice(-5) : c.phones_ok,
    when_ok: facts.when ? uniq([...(c.when_ok ?? []), facts.when]).slice(-5) : c.when_ok,
    open: (c.open ?? []).filter((g) => !g.options.some((o) => has(cars, o))),
  };
}

// ---------- جواب مشتری: بله / نه / چیز دیگر ----------

const YES = new Set(
  [
    "بله", "بلی", "بعله", "آره", "آری", "اره", "آرع", "درسته", "درست", "صحیحه", "صحیح", "دقیقا", "دقیقاً", "همینه",
    "همونه", "همون", "همین", "اوکی", "اوکیه", "باشه", "حتما", "حتماً", "چشم", "قطعا", "قطعاً", "البته", "عالیه",
    "خوبه", "آفرین", "ok", "okay", "yes", "yep", "بلههه", "آرههه", "تاییده", "تایید", "تأیید", "موافقم", "ثبت",
    "کنید", "کن", "بکنید", "بفرمایید",
  ].map(normalizeFa),
);
const FILLER = new Set(
  [
    "خب", "خوب", "آقا", "خانم", "خانوم", "جان", "دیگه", "که", "و", "هم", "عزیز", "ممنون", "مرسی", "متشکرم", "لطفا",
    "لطفاً", "خیلی", "والا", "بابا", "آ", "اوم", "ام", "هست", "هستش", "همه", "چیز", "اطلاعات", "شماره", "منظورم",
  ].map(normalizeFa),
);
const NO_FIRST = new Set(["نه", "نخیر", "خیر", "نچ", "no", "nope"].map(normalizeFa));

export type ReplyKind = "yes" | "no" | "other";

/**
 * جواب کوتاه مشتری به سؤال تأیید. «بله سیتروئن سی سه» هم بله است اگر نام خودرو همان مورد انتظار باشد.
 * «بله ولی ساعت شش» بله نیست (اصلاح دارد).
 */
export function classifyReply(text: string, u?: CarUnderstanding | null, expectedCars: string[] = []): ReplyKind {
  let t = text;
  // نام خودروی مورد انتظار را از متن بردار
  for (const m of u?.matches ?? []) {
    if (m.names.some((n) => has(expectedCars, n))) t = t.replace(m.text, " ").replace(m.heard, " ");
  }
  const flat = normalizeFa(t).replace(/[.,،؛;:!?؟«»"'()\-_/]+/g, " ").trim();
  if (!flat) return expectedCars.length && t !== text ? "yes" : "other";
  if (/(اشتباه|غلط|درست نیست|درست نمیشه|نه خیر|نه نه)/.test(flat)) return "no";
  const words = flat.split(" ");
  if (NO_FIRST.has(words[0])) return "no";
  let yes = false;
  const rest: string[] = [];
  for (const w of words) {
    if (YES.has(w)) yes = true;
    else if (!FILLER.has(w)) rest.push(w);
  }
  if (!yes && t !== text && !rest.length) return "yes"; // فقط نام همان خودرو را تکرار کرد
  return yes && rest.length <= 1 ? "yes" : "other";
}

// ---------- اطلاعات مهم هر درخواست ----------

/** نام کامل خودرو از برند و مدل (یا از کد خودروی موجودی) */
export async function carFact(brand?: string | null, model?: string | null): Promise<{ name: string; options?: string[] } | null> {
  const b = (brand ?? "").trim();
  const m0 = (model ?? "").trim();
  // «پژو» + «پژو ۲۰۷» → «پژو ۲۰۷»
  const raw = b && m0 && normalizeFa(m0).includes(normalizeFa(b)) ? m0 : [b, m0].filter(Boolean).join(" ");
  if (!raw) return null;
  const u = await understandCarNames(raw);
  const m = u.matches.at(-1);
  if (!m) return { name: raw };
  return { name: m.names[0], ...(m.alternatives?.length ? { options: m.alternatives } : {}) };
}

export async function carFactFromCode(code?: string | null) {
  if (!code) return null;
  const car = await q1<{ brand: string; model: string }>("SELECT brand, model FROM cars WHERE lower(code) = lower($1)", [code]);
  return car ? carFact(car.brand, car.model) : null;
}

export function whenText(date: string, time: string): string {
  const d = tehranToDate(date, time);
  return d ? `${jalaliDate(d, false)} ساعت ${timeToWords(time)}` : `${date} ${time}`;
}

/** متن خلاصه‌ای که دستیار پیش از ثبت برای مشتری می‌خواند */
export function readBack(tool: string, args: Record<string, unknown>, facts: Facts, voice: boolean): string {
  const parts: string[] = [];
  const car = facts.cars?.[0];
  const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : "";
  if (tool === "book_appointment") {
    const kind = APPT_KIND[String(args.kind)] ?? APPT_KIND.visit;
    parts.push(`${kind}${car ? ` ${car}` : ""}`);
    if (facts.when) {
      const [d, t] = facts.when.split(" ");
      parts.push(whenText(d, t));
    }
  } else if (tool === "register_sell_request") {
    parts.push(`${args.trade_in ? "معاوضه‌ی" : "فروش"} ${car ?? `${args.brand ?? ""} ${args.model ?? ""}`.trim()}`);
  } else if (tool === "request_callback") {
    parts.push("تماس همکار فروش");
  } else if (car) {
    parts.push(`درخواست ${car}`);
  }
  if (name) parts.push(`به نام ${name}`);
  if (facts.phone) parts.push(`با شماره‌ی ${voice ? phoneToWords(facts.phone) : facts.phone}`);
  return parts.join("، ");
}

/**
 * پیش از اجرای ابزار ثبت صدا زده می‌شود. اگر اطلاعات تأییدنشده‌ای هست، درخواست را نگه می‌دارد و
 * needs_confirmation برمی‌گرداند؛ وگرنه null (یعنی ثبت کن).
 */
export async function gate(
  ctx: Ctx,
  tool: string,
  args: Record<string, unknown>,
  input: { cars?: ({ name: string; options?: string[] } | null)[]; phone?: string | null; when?: string | null },
): Promise<Record<string, unknown> | null> {
  const facts: Facts = {
    ...(input.cars?.some(Boolean) ? { cars: input.cars.filter((c): c is { name: string } => !!c).map((c) => c.name) } : {}),
    ...(input.phone ? { phone: input.phone } : {}),
    ...(input.when ? { when: input.when } : {}),
  };
  const c = await loadConfirm(ctx.callId);
  if (ctx.confirmed) {
    await saveConfirm(ctx.callId, { ...markOk(c, facts), pending: null });
    return null;
  }

  const voice = ctx.channel !== "chat" || ctx.spoken === true;
  const reasons: string[] = [];
  let options: string[] = [];
  for (const car of (input.cars ?? []).filter((x): x is { name: string; options?: string[] } => !!x)) {
    if (has(c.cars_ok, car.name)) continue;
    const group = (c.open ?? []).find((g) => has(g.options, car.name));
    if (group || car.options?.length) {
      reasons.push("car_ambiguous");
      options = uniq([...options, ...(group?.options ?? []), ...(car.options ?? [])]);
    } else if (voice) reasons.push("car");
  }
  const caller = normalizePhone(ctx.callerNumber);
  if (facts.phone && voice && facts.phone !== caller && !has(c.phones_ok, facts.phone)) reasons.push("phone");
  if (facts.when && voice && !has(c.when_ok, facts.when)) reasons.push("when");
  if (!reasons.length) return null;

  const summary = readBack(tool, args, facts, voice);
  const onlyCar = reasons.every((r) => r === "car_ambiguous");
  const ask = onlyCar && facts.cars?.length ? `منظورتون ${facts.cars[0]} هست؟` : `${summary}؛ درسته؟`;
  await saveConfirm(ctx.callId, { ...c, pending: { tool, args, facts, ask, reasons } });
  return {
    ok: false,
    status: "needs_confirmation",
    ask,
    read_back: summary,
    ...(options.length > 1 ? { options } : {}),
    hint:
      "هنوز چیزی ثبت نشده. همین سؤال (ask) را کوتاه و محاوره‌ای از مشتری بپرس و منتظر جواب بمان؛ نگو «ثبت شد». " +
      "اگر مشتری «بله» بگوید سیستم خودش همین را ثبت می‌کند. اگر چیزی را اصلاح کرد، ابزار را با اطلاعات درست دوباره صدا بزن." +
      (options.length > 1 ? ` گزینه‌های ممکن: ${options.join("، ")}.` : ""),
  };
}

// ---------- هر نوبت مشتری ----------

function mentionsPhone(text: string, phone: string): boolean {
  const digits = toEnDigits(text).replace(/\D/g, "");
  if (digits.includes(phone) || digits.includes(phone.slice(1))) return true;
  return key(text).includes(key(phoneToWords(phone)));
}

/**
 * پیش از پاسخ مدل: جواب مشتری به سؤال تأیید را بررسی می‌کند، نام‌های مبهم تازه را یادداشت می‌کند و
 * اگر مشتری درخواست در انتظار را تأیید کرد، آن را برای اجرا برمی‌گرداند.
 */
export async function beforeTurn(opts: {
  callId: string;
  channel: Channel;
  state: Record<string, unknown>;
  userText: string;
  understood: CarUnderstanding;
  stt?: SttDetail | null;
  lastAssistant: string | null;
}): Promise<{ execute?: PendingAction; notes: string[] }> {
  const { callId, channel, state, userText, understood, stt, lastAssistant } = opts;
  let c = confirmOf(state);
  const before = JSON.stringify(c);
  const notes: string[] = [];
  let execute: PendingAction | undefined;

  const pending = c.pending ?? null;
  const reply = classifyReply(userText, understood, pending?.facts.cars ?? []);
  if (pending) {
    if (reply === "yes") {
      execute = pending;
      c = { ...markOk(c, pending.facts), pending: null };
      notes.push(`مشتری «${pending.ask}» را تأیید کرد و ثبت انجام شد؛ نتیجه‌ی ابزار در تاریخچه است. کوتاه بگو ثبت شد و ادامه بده.`);
    } else {
      c = { ...c, pending: null };
      notes.push(
        reply === "no"
          ? `مشتری گفت «${pending.ask}» درست نیست؛ چیزی ثبت نشد. بپرس کدام قسمت اشتباه است و بعد با اطلاعات درست دوباره ابزار را صدا بزن.`
          : `مشتری به سؤال تأیید («${pending.ask}») جواب «بله» نداد؛ چیزی ثبت نشد. اگر اطلاعات را اصلاح کرد، با اطلاعات اصلاح‌شده دوباره ابزار را صدا بزن؛ وگرنه به حرفش جواب بده.`,
      );
    }
  } else if (reply === "yes" && lastAssistant) {
    // «منظورتون سیتروئن C3 هست؟» ← «بله»
    const said = await understandCarNames(lastAssistant);
    const cars = uniq(said.matches.filter((m) => !m.alternatives?.length && m.names.length === 1).map((m) => m.names[0]));
    if (cars.length === 1 && /[؟?]/.test(lastAssistant)) {
      c = markOk(c, { cars });
      notes.push(`مشتری تأیید کرد که منظورش ${cars[0]} است.`);
    }
    const phone = typeof state.customer_phone === "string" ? state.customer_phone : null;
    if (phone && mentionsPhone(lastAssistant, phone)) c = markOk(c, { phone });
  }

  // نام‌های مبهم تازه
  const open = [...(c.open ?? [])];
  const addGroup = (heard: string, options: string[]) => {
    if (options.some((o) => has(c.cars_ok, o))) return; // قبلاً معلوم شده
    const opts = uniq(options);
    if (!opts.length) return;
    const k = opts.map(key).sort().join("|");
    if (open.some((g) => g.options.map(key).sort().join("|") === k)) return;
    open.push({ heard, options: opts.slice(0, 5) });
  };
  for (const m of understood.matches) if (m.alternatives?.length) addGroup(m.heard, m.alternatives);
  for (const f of understood.fuzzy ?? []) addGroup(f.heard, f.near);
  if (stt?.cars === "conflict" && stt.conflictCars?.length) {
    addGroup(`${stt.primary.text} / ${stt.secondary?.text ?? ""}`.slice(0, 120), stt.conflictCars);
    notes.push(
      `دو موتور تشخیص گفتار نام خودرو را متفاوت شنیدند (${stt.conflictCars.join(" یا ")}). پیش از هر کاری کوتاه بپرس منظور مشتری کدام است.`,
    );
  }
  // نامی که واضح و بی‌ابهام گفته شد، گروه مبهمِ قبلی را می‌بندد
  const clean = understood.matches.filter((m) => !m.alternatives?.length && m.names.length === 1).map((m) => m.names[0]);
  const stillOpen = open.filter((g) => !g.options.some((o) => has(clean, o)) || stt?.cars === "conflict");
  if (channel === "chat") {
    const chosen = clean.filter((n) => open.some((g) => has(g.options, n)));
    if (chosen.length) c = { ...c, cars_ok: uniq([...(c.cars_ok ?? []), ...chosen]).slice(-10) };
  }
  c = { ...c, open: stillOpen.slice(-6) };

  if (JSON.stringify(c) !== before) await saveConfirm(callId, c);
  return { ...(execute ? { execute } : {}), notes };
}

/** بخش «تأیید پیش از ثبت» در دستورالعمل مدل */
export function confirmPromptLines(c: ConfirmState, voice: boolean): string[] {
  const lines: string[] = [];
  for (const g of c.open ?? []) {
    lines.push(`نام خودرو هنوز معلوم نیست («${g.heard}»): ${g.options.join(" یا ")}. بدون پرسیدن یکی را انتخاب نکن؛ بپرس «منظورتون ${g.options[0]} هست؟»`);
  }
  if (c.pending) lines.push(`منتظر جواب مشتری به سؤال تأیید: «${c.pending.ask}» (هنوز ثبت نشده)`);
  const ok = [
    c.cars_ok?.length ? `خودرو: ${c.cars_ok.join("، ")}` : "",
    voice && c.phones_ok?.length ? `شماره: ${c.phones_ok.join("، ")}` : "",
  ].filter(Boolean);
  if (ok.length) lines.push(`مشتری این‌ها را تأیید کرده: ${ok.join(" — ")}`);
  return lines;
}
