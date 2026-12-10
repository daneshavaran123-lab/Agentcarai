// فهم نام خودرو در متنِ تبدیل‌شده از گفتار
//
// منبع نام‌ها، به ترتیب اولویت:
//   ۱. نام‌هایی که نمایشگاه در پنل ← «نام خودروها» نوشته (تنظیم car_vocab)
//   ۲. موجودی (برند و مدل خودروها + ستون «نام‌های دیگر» در اکسل)
//   ۳. فهرست آماده‌ی بازار ایران (catalog.ts)
//
// خروجی: متن اصلاح‌شده («یه دویست و شیش تیپ پنج» → «یه پژو ۲۰۶ تیپ ۵»)، نام‌های پیداشده و
// یادداشت برای مدل زبانی وقتی مطمئن نیستیم («اس فایو»: هایما S5 یا جک S5؟).

import { normalizeFa, toFaDigits } from "../persian";
import { CATALOG, FAMOUS_NUMERIC_MODELS, MANUFACTURERS } from "./catalog";
import { bareWord, canonKey, editDistance, phonetic, tokenize, type Token } from "./spoken";

export type VocabSource = "custom" | "inventory" | "catalog";
const RANK: Record<VocabSource, number> = { custom: 0, inventory: 1, catalog: 2 };

type FormKind = "brand" | "full" | "model" | "numeric" | "alias";

type Form = {
  keys: string[];
  target: string; // متن درست برای جایگزینی
  kind: FormKind;
  numeric: boolean; // فقط عدد («۲۰۶»)
  letters: number; // تعداد حرف لاتین
  explicit: boolean; // نام دیگری که نمایشگاه خودش نوشته
};

type Entry = {
  name: string;
  brand: string;
  model: string;
  source: VocabSource;
  brandOnly: boolean;
  forms: Form[];
};

type Cand = { entry: Entry; form: Form };

export type Vocab = {
  entries: Entry[];
  index: Map<string, Cand[]>;
  fuzzy: { p: string; entry: Entry }[];
};

export type CarMatch = {
  heard: string; // همان چیزی که در متن بود
  text: string; // چیزی که در متن نهایی آمد
  names: string[]; // نام خودرو (بیش از یکی یعنی مبهم)
  source: VocabSource;
  inStock: boolean;
  changed: boolean;
  /** خودروهای دیگری که ممکن است منظور باشند (بدون تأیید مشتری نباید ثبت شود) */
  alternatives?: string[];
};

export type CarUnderstanding = {
  text: string;
  changed: boolean;
  matches: CarMatch[];
  hints: string[];
  /** کلمه‌هایی که فقط شبیه نام خودرو بودند (یک حرف اختلاف) */
  fuzzy?: { heard: string; near: string[] }[];
};

// ---------- واژه‌های کمکی ----------

const ph = (words: string[]) => new Set(words.map((w) => phonetic(w)));

/** کلمه‌هایی که به‌تنهایی نام خودرو نیستند («وانت»، «پلاس») */
const GENERIC = ph([
  "وانت", "کوپه", "سری", "کلاس", "پلاس", "پرو", "توربو", "اتوماتیک", "اتومات", "نیو", "جدید", "کراس", "اسپرت",
  "اسپورت", "مکس", "هاچبک", "سدان", "هیبرید", "پرایم", "پرستیژ", "تیپ", "مدل", "دار",
]);

/** بعد از عدد: یعنی عدد، قیمت یا مقدار است نه مدل («دویست و شش میلیون») */
const UNIT_AFTER = ph([
  "میلیون", "ملیون", "میلیارد", "ملیارد", "تومن", "تومان", "تومنی", "تومانی", "هزار", "کیلومتر", "کیلو", "کا",
  "تا", "تایی", "ساعت", "سال", "ساله", "ماه", "ماهه", "روز", "هفته", "دقیقه", "درصد", "متر", "نفر", "بار", "قسط",
  "میل", "ام", "امین",
]);
/** قبل از عدد: «ساعت پنج»، «دو میلیارد و چهارصد و پنج»، «شماره‌ی ...» */
const UNIT_BEFORE = ph([
  "میلیون", "ملیون", "میلیارد", "ملیارد", "تومن", "تومان", "ساعت", "سال", "شماره", "کد", "پلاک", "صفحه", "ساعته",
]);

/** نام حرف لاتینی که کلمه‌ی رایج هم هست: «کی هفت» (کی؟ ساعت هفت) را K7 حساب نکن */
const WEAK_LETTERS = new Set(["کی", "دی", "او", "ان", "ای", "زد", "وی"]);

/** اگر قبل از کلمه این‌ها آمد، احتمالاً اسم شخص است («اسمم تارا است») */
const NAME_CUES = ph(["اسم", "اسمم", "اسمش", "اسمشون", "اسمتون", "نام", "نامم", "خانم", "خانوم", "آقا", "آقای", "دخترم", "پسرم"]);

/** کلمه‌های رایجی که شبیه نام خودرو نوشته می‌شوند ولی نام خودرو نیستند */
const STOP_WORDS = new Set(["رعنا", "عذرا", "ثانی", "در ثانی"].map((w) => flat(w)));

/** بعد از این کلمه‌ها عدد گفتاری به رقم تبدیل می‌شود («تیپ پنج» → «تیپ ۵») */
const NUMBER_CUES = ph(["تیپ", "مدل", "سال", "سری"]);

function flat(s: string): string {
  return normalizeFa(s).replace(/\s+/g, "");
}

const isWordTok = (t: Token) => !t.letter && t.num === undefined && /^[PW]:/.test(t.keys[0]);
const isNumTok = (t: Token) => t.num !== undefined && !t.letter;

function splitList(s: string | null | undefined): string[] {
  return (s ?? "")
    .split(/[،,؛;\n|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const uniq = <T>(xs: T[]) => [...new Set(xs)];

// ---------- ساخت شکل‌ها ----------

function formsOf(phrase: string, target: string, kind: FormKind, explicit = false): Form[] {
  const toks = tokenize(phrase);
  if (!toks.length) return [];
  const base: Form = {
    keys: toks.map((t) => canonKey(t.keys[0])),
    target,
    kind,
    numeric: toks.every(isNumTok),
    letters: toks.filter((t) => t.letter).length,
    explicit,
  };
  const out = [base];
  // «دنا پلاس» ← «دناپلاس» ، «ری‌را» ← «ریرا»
  const glued: string[] = [];
  let run = "";
  let joined = false;
  for (const t of toks) {
    if (isWordTok(t) && t.persian) {
      if (run) joined = true;
      run += t.persian;
      continue;
    }
    if (run) glued.push(`P:${phonetic(run)}`);
    run = "";
    glued.push(canonKey(t.keys[0]));
  }
  if (run) glued.push(`P:${phonetic(run)}`);
  if (joined) out.push({ ...base, keys: glued });
  return out;
}

/** مدل بدون برند گفته شود هم قبول است؟ («توسان» بله، «LX» و «۳» و «وانت» نه) */
function aloneAllowed(phrase: string): boolean {
  const toks = tokenize(phrase);
  if (toks.some((t) => isWordTok(t) && !GENERIC.has(t.persian ?? ""))) return true;
  if (toks.some((t) => isNumTok(t) && FAMOUS_NUMERIC_MODELS.has(t.num!))) return true;
  return toks.some((t) => t.letter) && toks.some(isNumTok);
}

function startsWithBrand(model: string, brand: string): boolean {
  const m = flat(model);
  const b = flat(brand);
  return !!b && m.startsWith(b);
}

function modelForms(brandNames: string[], model: string, names: string[], display: string): Form[] {
  const out: Form[] = [];
  for (const m of names) {
    for (const b of brandNames) if (!startsWithBrand(m, b)) out.push(...formsOf(`${b} ${m}`, display, "full"));
    if (!aloneAllowed(m)) continue;
    const numericOnly = tokenize(m).every(isNumTok);
    out.push(...formsOf(m, numericOnly ? display : model, numericOnly ? "numeric" : "model"));
  }
  return out;
}

const MANUFACTURER_SET = new Set(MANUFACTURERS.map(flat));
const isManufacturer = (brand: string) => MANUFACTURER_SET.has(flat(brand));

let catalogCache: Entry[] | null = null;

function catalogEntries(): Entry[] {
  if (catalogCache) return catalogCache;
  const out: Entry[] = [];
  for (const b of CATALOG) {
    const brandNames = uniq([b.brand, ...(b.aliases ?? [])]);
    out.push({
      name: b.brand,
      brand: b.brand,
      model: "",
      source: "catalog",
      brandOnly: true,
      forms: brandNames.flatMap((n) => formsOf(n, b.brand, "brand")),
    });
    for (const m of b.models) {
      const [model, ...aliases] = Array.isArray(m) ? m : [m];
      const display = b.prefix ? `${b.brand} ${model}` : model;
      out.push({
        name: display,
        brand: b.brand,
        model,
        source: "catalog",
        brandOnly: false,
        forms: modelForms(brandNames, model, [model, ...aliases], display),
      });
    }
  }
  catalogCache = out;
  return out;
}

const keyStr = (f: Form) => f.keys.join(" ");

/** شکل‌های یک خودروی فهرست را به نام موجودی برمی‌گرداند (تا جستجو همان املای موجودی را پیدا کند) */
function retarget(forms: Form[], model: string, display: string): Form[] {
  return forms.map((f) => ({ ...f, target: f.kind === "model" ? model : display }));
}

/** چند کلمه‌ی بعد از نام، همان انتهای نام درست است؟ («دیگنتی پرایم» با «دیگنتی» = «دیگنیتی پرایم») */
function repeatedTail(toks: Token[], from: number, target: string, spanLen: number): number {
  const tt = tokenize(target);
  for (let k = Math.min(3, tt.length - spanLen); k >= 1; k--) {
    const tail = tt.slice(-k);
    if (from + k > toks.length) continue;
    if (tail.every((t, j) => toks[from + j].keys.some((x) => canonKey(x) === canonKey(t.keys[0])))) return k;
  }
  return 0;
}

export type InventoryRow = { brand: string | null; model: string | null; aliases: string | null };

function inventoryEntries(rows: InventoryRow[], catalog: Entry[]): Entry[] {
  // کلید شکل‌ها ← خودروهای فهرست (برای یکی کردن «توسن» موجودی با «توسان» فهرست)
  const byKeys = new Map<string, Entry[]>();
  for (const e of catalog)
    for (const f of e.forms) {
      const k = keyStr(f);
      const list = byKeys.get(k) ?? [];
      if (!list.includes(e)) list.push(e);
      byKeys.set(k, list);
    }
  const lookup = (phrase: string, brandOnly: boolean, brandNames: string[] = []): Entry | undefined => {
    const brandSet = new Set(brandNames.map(flat));
    const hits = formsOf(phrase, "", "model").flatMap((f) =>
      (byKeys.get(keyStr(f)) ?? []).filter((e) => e.brandOnly === brandOnly),
    );
    return hits.find((e) => brandSet.has(flat(e.brand))) ?? hits[0];
  };

  const out: Entry[] = [];
  const brands = new Map<string, Entry>();
  for (const r of rows) {
    const brand = (r.brand ?? "").trim();
    const model = (r.model ?? "").trim();
    if (!model) continue;

    // برند
    let brandNames = brand ? [brand] : [];
    if (brand && !isManufacturer(brand)) {
      const cb = lookup(brand, true);
      const aliases = (cb && CATALOG.find((c) => c.brand === cb.brand)?.aliases) || [];
      if (cb) brandNames = uniq([brand, cb.brand, ...aliases]);
      if (!brands.has(flat(brand))) {
        const e: Entry = {
          name: brand,
          brand,
          model: "",
          source: "inventory",
          brandOnly: true,
          forms: cb ? retarget(cb.forms, brand, brand) : formsOf(brand, brand, "brand"),
        };
        brands.set(flat(brand), e);
        out.push(e);
      }
    }

    const display = !brand || isManufacturer(brand) || startsWithBrand(model, brand) ? model : `${brand} ${model}`;
    const forms = modelForms(brandNames, model, [model], display);
    for (const a of splitList(r.aliases)) forms.push(...formsOf(a, display, "alias", true));

    // همان خودرو در فهرست آماده: تلفظ‌های آن را هم بگیر
    // اگر با نام کامل پیدا شد (برند «دیگنیتی»، مدل «پرایم»)، نام بدون برند فهرست هم نام کامل موجودی است
    const byModel = lookup(model, false, brandNames);
    const ce = byModel ?? (display !== model ? lookup(display, false, brandNames) : undefined);
    if (ce) forms.push(...retarget(ce.forms, byModel ? model : display, display));

    out.push({ name: display, brand, model, source: "inventory", brandOnly: false, forms });
  }
  return out;
}

export type CustomVocabLine = { name: string; aliases: string[] };

/** «نام درست = تلفظ۱، تلفظ۲» در هر خط */
export function parseCustomVocab(text: string): CustomVocabLine[] {
  const out: CustomVocabLine[] = [];
  for (const line of (text ?? "").split(/\r?\n/)) {
    const l = line.trim();
    if (!l || l.startsWith("#")) continue;
    const eq = l.indexOf("=");
    const name = (eq >= 0 ? l.slice(0, eq) : l).trim();
    if (!name) continue;
    out.push({ name, aliases: eq >= 0 ? splitList(l.slice(eq + 1)) : [] });
  }
  return out;
}

function customEntries(lines: CustomVocabLine[]): Entry[] {
  return lines.map((l) => ({
    name: l.name,
    brand: "",
    model: l.name,
    source: "custom" as const,
    brandOnly: false,
    forms: [l.name, ...l.aliases].flatMap((a) => formsOf(a, l.name, "alias", true)),
  }));
}

export function buildVocab(custom: CustomVocabLine[], inventory: InventoryRow[]): Vocab {
  const catalog = catalogEntries();
  const entries = [...customEntries(custom), ...inventoryEntries(inventory, catalog), ...catalog];
  const index = new Map<string, Cand[]>();
  const fuzzy: Vocab["fuzzy"] = [];
  const seenFuzzy = new Set<string>();
  for (const entry of entries) {
    const seen = new Set<string>();
    for (const form of entry.forms) {
      const k = keyStr(form);
      if (seen.has(k + "|" + form.target)) continue;
      seen.add(k + "|" + form.target);
      const list = index.get(form.keys[0]) ?? [];
      list.push({ entry, form });
      index.set(form.keys[0], list);
      // جستجوی تقریبی فقط برای نام‌های تک‌کلمه‌ای بلند
      if (form.keys.length === 1 && form.keys[0].startsWith("P:")) {
        const p = form.keys[0].slice(2);
        if (p.length >= 6 && !seenFuzzy.has(p + entry.name)) {
          seenFuzzy.add(p + entry.name);
          fuzzy.push({ p, entry });
        }
      }
    }
  }
  return { entries, index, fuzzy };
}

// ---------- پیدا کردن نام‌ها در متن ----------

function matchesAt(toks: Token[], i: number, form: Form): string | null {
  let lastKey = "";
  for (let j = 0; j < form.keys.length; j++) {
    const t = toks[i + j];
    const keys = j === 0 ? t.keys : [...t.keys, ...(t.alt ?? [])];
    const k = keys.find((x) => canonKey(x) === form.keys[j]);
    if (!k) return null;
    lastKey = k;
  }
  return lastKey;
}

function guardsOk(toks: Token[], i: number, form: Form, coveredUntil: number): boolean {
  const len = form.keys.length;
  if (form.numeric) {
    const prev = i > 0 ? toks[i - 1] : undefined;
    const next = toks[i + len];
    const cur = toks[i];
    if (prev && i - 1 >= coveredUntil && !cur.andBefore && prev.num !== undefined) return false;
    if (prev && UNIT_BEFORE.has(prev.persian ?? "")) return false;
    if (next && next.num !== undefined && !next.andBefore) return false;
    if (next && UNIT_AFTER.has(next.persian ?? "")) return false;
  }
  if (!form.explicit && form.kind !== "brand" && form.kind !== "full" && form.letters < 2) {
    const first = toks[i];
    if (first.letter && WEAK_LETTERS.has(bareWord(first.raw))) return false;
  }
  return true;
}

type Found = { len: number; cands: Cand[]; lastKey: string; others: string[] };

function bestAt(v: Vocab, toks: Token[], i: number, coveredUntil: number): Found | null {
  let best: Cand[] = [];
  let bestLen = 0;
  let lastKey = "";
  for (const k of new Set(toks[i].keys.map(canonKey))) {
    for (const c of v.index.get(k) ?? []) {
      const len = c.form.keys.length;
      if (len < bestLen || i + len > toks.length) continue;
      const lk = matchesAt(toks, i, c.form);
      if (lk === null || !guardsOk(toks, i, c.form, coveredUntil)) continue;
      if (len > bestLen) {
        best = [c];
        bestLen = len;
        lastKey = lk;
      } else best.push(c);
    }
  }
  if (!best.length) return null;
  // اولویت: نام‌های نمایشگاه، بعد موجودی، بعد فهرست آماده؛ و مدل قبل از برند تنها
  const rank = Math.min(...best.map((c) => RANK[c.entry.source]));
  const lower = best.filter((c) => RANK[c.entry.source] > rank && !c.entry.brandOnly).map((c) => c.entry.name);
  best = best.filter((c) => RANK[c.entry.source] === rank);
  if (best.some((c) => !c.entry.brandOnly)) best = best.filter((c) => !c.entry.brandOnly);
  const chosen = new Set(best.map((c) => flat(c.entry.name)));
  const others = uniq(lower).filter((n) => !chosen.has(flat(n)));
  return { len: bestLen, cands: best, lastKey, others };
}

/** پسوند گفتاری کلمه‌ی آخر («طیباست» → «تیبا» + «ست») */
function suffixOf(tok: Token, matchedKey: string): string {
  if (!matchedKey.startsWith("P:") || !tok.persian) return "";
  const stem = matchedKey.slice(2);
  if (stem === tok.persian || !tok.persian.startsWith(stem)) return "";
  const suf = tok.persian.slice(stem.length);
  const tail = tok.raw.slice(-suf.length);
  return phonetic(tail) === suf ? tail : "";
}

export function understandWith(v: Vocab, text: string): CarUnderstanding {
  const toks = tokenize(text);
  const edits: { start: number; end: number; text: string }[] = [];
  const matches: CarMatch[] = [];
  const hints: string[] = [];
  const covered = new Set<number>();
  let coveredUntil = 0;

  let i = 0;
  while (i < toks.length) {
    const found = bestAt(v, toks, i, coveredUntil);
    if (!found) {
      i++;
      continue;
    }
    const { cands, lastKey, others } = found;
    let len = found.len;
    const first = toks[i];
    let last = toks[i + len - 1];

    // کلمه‌ی رایجی که فقط شبیه نام خودرو است
    if (STOP_WORDS.has(flat(text.slice(first.start, last.end)))) {
      i += len;
      continue;
    }

    const names = uniq(cands.map((c) => c.entry.name));
    const suffix = suffixOf(last, lastKey);
    let targets = uniq(cands.map((c) => c.form.target + suffix));
    // یک خودرو با چند شکل: کامل‌ترین نام
    if (names.length === 1 && targets.length > 1) targets = [targets.reduce((a, b) => (b.length > a.length ? b : a))];
    if (targets.length === 1 && !suffix) {
      const extra = repeatedTail(toks, i + len, targets[0], len);
      if (extra) {
        len += extra;
        last = toks[i + len - 1];
      }
    }
    const heard = text.slice(first.start, last.end);
    const source = cands[0].entry.source;
    const inStock = cands.some((c) => c.entry.source === "inventory");
    const prev = i > 0 ? toks[i - 1] : undefined;
    const personName = len === 1 && isWordTok(first) && !!prev && NAME_CUES.has(prev.persian ?? "");

    if (personName) {
      hints.push(`«${heard}» بعد از «${prev!.raw}» آمده و احتمالاً اسم شخص است، نه ${names.join(" یا ")}.`);
    } else if (targets.length === 1) {
      const target = targets[0];
      const digitsOnly = cands[0].form.numeric && toks.slice(i, i + len).every((t) => /^[0-9۰-۹٠-٩]+$/.test(t.raw));
      const changed = normalizeFa(heard) !== normalizeFa(target) && !digitsOnly;
      if (changed) edits.push({ start: first.start, end: last.end, text: target });
      const alternatives = names.length > 1 ? names : others.length && inStock ? [names[0], ...others] : undefined;
      matches.push({ heard, text: changed ? target : heard, names, source, inStock, changed, ...(alternatives ? { alternatives } : {}) });
      if (names.length > 1) hints.push(`«${heard}» ممکن است ${names.join(" یا ")} باشد؛ اگر از گفتگو معلوم نیست بپرس.`);
      else if (others.length && inStock)
        hints.push(`«${heard}» را ${names[0]} (موجود) در نظر گرفتیم؛ ممکن است منظور ${others.join(" یا ")} باشد.`);
    } else {
      matches.push({ heard, text: heard, names, source, inStock, changed: false, alternatives: names });
      hints.push(`«${heard}» ممکن است ${names.join(" یا ")} باشد؛ اگر از گفتگو معلوم نیست بپرس.`);
    }
    for (let j = i; j < i + len; j++) covered.add(j);
    i += len;
    coveredUntil = i;
  }

  // «تیپ پنج» → «تیپ ۵» ، «مدل نود و هشت» → «مدل ۹۸»
  for (let j = 1; j < toks.length; j++) {
    const t = toks[j];
    if (covered.has(j) || !isNumTok(t) || /^[0-9۰-۹٠-٩]+$/.test(t.raw)) continue;
    if (NUMBER_CUES.has(toks[j - 1].persian ?? "")) edits.push({ start: t.start, end: t.end, text: toFaDigits(t.num!) });
  }

  // نام‌های نزدیک (یک حرف اختلاف) فقط به عنوان یادداشت
  let fuzzyCount = 0;
  const fuzzy: { heard: string; near: string[] }[] = [];
  for (let j = 0; j < toks.length && fuzzyCount < 3; j++) {
    const t = toks[j];
    const p = t.persian;
    if (covered.has(j) || !isWordTok(t) || !p || p.length < 6 || GENERIC.has(p) || STOP_WORDS.has(flat(t.raw))) continue;
    const near = uniq(
      v.fuzzy
        .filter((f) => f.p[0] === p[0] && Math.abs(f.p.length - p.length) <= 1 && editDistance(f.p, p) === 1)
        .sort((a, b) => RANK[a.entry.source] - RANK[b.entry.source])
        .map((f) => f.entry.name),
    ).slice(0, 3);
    if (near.length) {
      hints.push(`«${t.raw}» شاید ${near.map((n) => `«${n}»`).join(" یا ")} باشد.`);
      fuzzy.push({ heard: t.raw, near });
      fuzzyCount++;
    }
  }

  edits.sort((a, b) => a.start - b.start);
  let out = "";
  let pos = 0;
  for (const e of edits) {
    out += text.slice(pos, e.start) + e.text;
    pos = e.end;
  }
  out += text.slice(pos);
  return { text: out, changed: out !== text, matches, hints, ...(fuzzy.length ? { fuzzy } : {}) };
}

/** یادداشت برای مدل زبانی درباره‌ی نام‌های پیام آخر */
export function carNotes(u: CarUnderstanding): string[] {
  const notes = u.matches
    .filter((m) => m.changed)
    .map((m) => `«${m.heard}» یعنی ${m.text}${m.inStock ? "" : " (در فهرست موجودی نیست؛ با search_cars بررسی کن)"}.`);
  return [...notes, ...u.hints];
}

// ---------- واژه‌نامه برای سرویس تبدیل گفتار به متن ----------

export type SttVocabulary = { names: string[]; prompt: string };

export function vocabularyOf(v: Vocab, maxChars: number): SttVocabulary {
  // مهم‌ترها اول: نام‌های نمایشگاه، موجودی، بعد فهرست آماده
  const names = uniq(
    (["custom", "inventory", "catalog"] as const).flatMap((s) =>
      v.entries.filter((e) => e.source === s).map((e) => e.name),
    ),
  );
  const chosen: string[] = [];
  let size = "خودروها: ".length;
  for (const n of names) {
    if (size + n.length + 2 > maxChars) break;
    chosen.push(n);
    size += n.length + 2;
  }
  // در متن راهنما مهم‌ترها آخر می‌آیند: Whisper اگر متن بلند باشد فقط انتهایش را نگه می‌دارد
  return { names, prompt: chosen.length ? `خودروها: ${chosen.reverse().join("، ")}.` : "" };
}

export function vocabStats(v: Vocab) {
  const count = (s: VocabSource) => v.entries.filter((e) => e.source === s && !e.brandOnly).length;
  return {
    custom: count("custom"),
    inventory: count("inventory"),
    catalog: count("catalog"),
    forms: v.entries.reduce((n, e) => n + e.forms.length, 0),
  };
}
