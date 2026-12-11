// «مدل نمایشی»: یک پاسخ‌گوی ساده‌ی قاعده‌محور برای تست سیستم بدون کلید API.
// هوشمند نیست؛ فقط کلمات کلیدی را تشخیص می‌دهد تا بشود کل مسیر (جستجو، ثبت مشتری، وقت بازدید و ...) را امتحان کرد.
// برای استفاده‌ی واقعی LLM_PROVIDER را روی openai بگذارید و سرویس ایرانی را وصل کنید.

import { formatPhone, normalizeFa, toFaDigits } from "../persian";
import { NUM_WORDS, parseAmounts } from "../amounts";
import type { ChatMessage } from "../providers/llm";

const BRANDS = [
  "پژو", "پارس", "سایپا", "شاهین", "کوییک", "پراید", "تیبا", "ساینا", "دنا", "تارا", "رانا", "سمند",
  "جک", "تیگو", "فونیکس", "چری", "تویوتا", "کمری", "هیوندای", "توسان", "النترا", "سوناتا", "کیا",
  "اسپورتیج", "سراتو", "رنو", "تندر", "مزدا", "هایما", "دیگنیتی", "لاماری", "ایران خودرو",
  // برندهایی که شاید در موجودی نباشند؛ باید جستجو شوند تا صادقانه بگوید «نداریم»
  "بنز", "مرسدس", "بی ام و", "پورشه", "لکسوس", "آئودی", "ولوو", "فولکس", "نیسان", "میتسوبیشی", "سوزوکی",
  "هوندا", "شورولت", "فورد", "لندکروز", "پرادو", "ام وی ام", "بیوک", "اپل", "سانگ یانگ", "رانگلر",
].map(normalizeFa);

/**
 * نام برندها و مدل‌های موجودی واقعی از خلاصه‌ای که در پیام سیستم آمده («برندها و مدل‌ها: کیا (اپتیما)؛ …»)،
 * تا دستیار نمایشی با موجودی هر نمایشگاهی (نه فقط فهرست بالا) جستجو کند.
 */
function inventoryNames(system: string): string[] {
  const line = system.match(/برندها و مدل‌ها: (.*?)\.(?: بازه| قیمت|\s*$)/m)?.[1];
  if (!line) return [];
  const names = line.split("؛ ").flatMap((part) => {
    const m = part.match(/^(.*?) \((.*)\)$/);
    return m ? [m[1], ...m[2].split("، ")] : [part];
  });
  return [...new Set(names.map((n) => normalizeFa(n).trim()).filter((n) => n.length >= 2))];
}

function nameIn(text: string, names: string[]): string | undefined {
  const lower = text.toLowerCase();
  return names
    .sort((a, b) => b.length - a.length)
    .find((n) => {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "u");
      return re.test(lower);
    });
}

/** کاربرد خودرو: کلمه‌ی کامل، تا «کارکرد» و «کارشناس» کاربرد «کار» حساب نشوند */
const USAGE: [string, RegExp][] = [
  ["خانواده", /(^|\s)خانواد/],
  ["شهری", /(^|\s)شهری/],
  ["سفر", /(^|\s)سفر/],
  ["کار", /(^|\s)(کار|کاری|کارم)(\s|$|،)/],
  ["تاکسی", /تاکسی/],
  ["اسنپ", /اسنپ/],
  ["اولین", /(^|\s)اولین/],
];
const usageIn = (t: string) => USAGE.filter(([, re]) => re.test(t)).map(([w]) => w);

/** اطلاعاتی که در موجودی ثبت نمی‌شود: باید به کارشناس فروش ارجاع شود، نه حدس */
const NO_DATA = /(گارانتی|وارانتی|ضمانت|تعمیر|اورهال|بیمه|(^|\s)سند(\s|$|ش)|(^|\s)وام(\s|$)|لیزینگ|خدمات پس از فروش|سابقه تصادف)/;

/** پرسیدن اینکه آدم است یا ربات */
const ASK_HUMAN = /(ربات|هوش مصنوعی|ادمی(د|ن)?(\s|$|\?|؟)|ادم هستی|ادم هستید|انسانی(د)?(\s|$|\?|؟)|انسان هستی|واقعی هستی|واقعی هستید)/;

/** پرسیدن اسم، مثل فروشنده: زود، طبیعی و فقط یک بار */
const ASK_NAME = "راستی، اسم شریفتون؟";
const NAME_ASKED = /(اسم شریفتون|با کی صحبت می‌کنم|به نام کی|اسم و شماره)/;
const NOTIFY_OFFERED = /خبرتون (کنیم|می‌کنیم)/;
const YES = /^(بله|بلی|اره|اری|باشه|حتما|اوکی|ok|لطفا|ممنون میشم|خوبه|اوهوم|چشم)(\s|$|،|!|\.)/;
/** کلمه‌هایی که اسم نیستند (در جواب «اسمتون؟» یا کنار شماره) */
const NOT_NAME = new Set(
  [
    "سلام", "ممنون", "مرسی", "بله", "اره", "باشه", "حتما", "هستم", "هست", "هستش", "است", "اسمم", "اسم", "اسمه", "نام", "نامم",
    "من", "شماره", "شمارم", "شماره م", "شمارمم", "موبایل", "موبایلم", "و", "هم", "به", "خوبم", "علیکم", "وقت", "بخیر", "عزیز",
    "دنبال", "ماشین", "خودرو", "میخوام", "می", "خوام", "دارین", "دارید", "لطفا", "بفرمایید", "اینه", "اینم", "این", "خیلی",
    "یه", "یک", "نه", "خیر", "نمیگم", "نمی", "گم", "چرا", "لازمه", "لازم", "بعدا", "فعلا", "مهم", "نیست", "چه", "چی", "کار", "قیمت",
    "رو", "را", "با", "از", "که", "تا", "در", "ها", "اینها", "اون", "اونا", "کدوم", "مقایسه", "بهتره", "کن", "کنید",
  ].map(normalizeFa),
);

/** متن برای خواندن اسم: رقم انگلیسی و ی/ک فارسی، ولی «آ» حفظ شود */
const light = (t: string) => t.replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/[‌‍]/g, " ");

/** strict: کل پیام باید همان اسم باشد (جواب کوتاه به «اسم شریفتون؟»)، نه جمله‌ای که اتفاقاً با چند کلمه شروع شده */
function tidyName(raw: string, strict = false): string | undefined {
  const all = raw.split(/\s+/).filter(Boolean);
  const stop = (w: string) => NOT_NAME.has(normalizeFa(w));
  const start = all.findIndex((w) => !stop(w));
  if (start < 0) return undefined;
  const words: string[] = [];
  const rest = all.slice(start);
  for (const w of rest) {
    if (stop(w)) break;
    words.push(w.replace(/(?<=[او])ست$/, ""));
  }
  if (strict && rest.slice(words.length).some((w) => !stop(w))) return undefined;
  if (!words.length || words.length > 3 || words.some((w) => !/^[آ-ی]{2,}$/.test(w))) return undefined;
  const name = words.join(" ");
  if (BRANDS.some((b) => normalizeFa(name).includes(b))) return undefined;
  return name;
}

/**
 * اسم مشتری از یک پیام: «اسمم رضاست»، «خانم احمدی هستم»، یا (فقط وقتی همین الان اسمش را پرسیدیم) «رضایی هستم» و «رضا رضایی».
 * عنوان «آقا/خانم» فقط اگر خود مشتری گفته باشد.
 */
export function nameFrom(content: string, justAsked: boolean): { name: string; title?: string } | null {
  const t = light(content).replace(/(?:\+?98|0)?9\d{9}/g, " ").replace(/[،,.!؟?:]/g, " ").replace(/\s+/g, " ").trim();
  const titled = t.match(/(آقای|اقای|خانم|خانوم)\s+([آ-ی]{2,}(?:\s[آ-ی]{2,})?)/);
  if (titled) {
    const name = tidyName(titled[2]);
    if (name) return { name, title: /خان/.test(titled[1]) ? "خانم" : "آقای" };
  }
  const said = t.match(/(?:اسمم|اسم من|نامم|نام من|به نام)\s+(?:هم\s+)?([آ-ی]{2,}(?:\s[آ-ی]{2,}){0,2})/);
  if (said) {
    const name = tidyName(said[1].replace(/\s+(هست|هستش|است|ه)$/, ""));
    if (name) return { name };
  }
  if (!justAsked || /[؟?]/.test(content)) return null;
  const name = tidyName(t.replace(/\s+(هستم|هستش|هست)$/, ""), true);
  return name ? { name } : null;
}

const assistantText = (m: ChatMessage | undefined) => (m?.role === "assistant" ? m.content ?? "" : "");

/** اسمی که در این گفت‌وگو یا تماس قبلی گفته شده */
function knownName(messages: ChatMessage[], system: string): { name: string; title?: string } | null {
  const saved = system.match(/"customer_name":"([^"]+)"/)?.[1] ?? system.match(/\(نام: ([^)]+)\)/)?.[1];
  let found: { name: string; title?: string } | null = saved ? { name: saved } : null;
  let prev: ChatMessage | undefined;
  for (const m of messages) {
    if (m.role === "user" && !/^\[(نتیجه‌ی ابزار|بررسی خودکار)/.test(m.content ?? "")) {
      const n = nameFrom(m.content ?? "", NAME_ASKED.test(assistantText(prev)));
      if (n) found = n.title || !found?.title ? n : found;
    }
    if (m.role !== "system") prev = m;
  }
  return found;
}

const nameAsked = (messages: ChatMessage[]) => messages.some((m) => NAME_ASKED.test(assistantText(m)));

/** «خوشبختم خانم احمدی» فقط وقتی خودش عنوان گفته؛ وگرنه بدون عنوان حدسی */
const nice = (n: { name: string; title?: string } | null) => (n?.title ? `خوشبختم ${n.title} ${n.name}.` : "خوشبختم.");

function lastNonSystem(messages: ChatMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role !== "system") return messages[i];
  return null;
}

function reply(text: string, end = false) {
  return JSON.stringify({ type: "reply", text, end_call: end });
}

function tool(name: string, args: Record<string, unknown>) {
  return JSON.stringify({ type: "tool", name, args });
}

type CarLite = { code: string; title: string; year: number | null; mileage_text: string; price_text: string };

function describe(c: CarLite) {
  const price = c.price_text === "قیمت اعلام نشده" ? "قیمتش را کارشناس فروش اعلام می‌کند" : `به قیمت ${c.price_text}`;
  return `${c.title}${c.year ? ` مدل ${toFaDigits(c.year)}` : ""}، ${c.mileage_text}، ${price}`;
}

/** آنچه از این گفت‌وگو می‌دانیم، برای انتخاب سؤال بعدی (هر بار فقط یک سؤال) */
type Known = { who: { name: string; title?: string } | null; askedName: boolean; usage: boolean; shown: boolean; chat: boolean };

/** سؤال بعدی فروشنده بعد از گرفتن اسم */
function nextAfterName(k: Known): string {
  if (!k.shown) return "بفرمایید، دنبال چه خودرویی هستید و بیشتر برای چه کاری می‌خواید؟";
  if (!k.usage) return "برای چه کاری بیشتر می‌خواید؟ شهری، خانوادگی، سفر یا کار؟ که اگه گزینه‌ی مناسب‌تری هم داشتیم بگم.";
  return "اگه بخواید یه وقت بازدید بذاریم تا از نزدیک ببینید؛ چه روزی براتون مناسبه؟";
}

const listCars = (cars: CarLite[]) =>
  cars.length === 1 ? describe(cars[0]) : cars.map((c, i) => `${["اول", "دوم", "سوم"][i]}، ${describe(c)}`).join("؛ ");

function replyToToolResult(name: string, r: Record<string, unknown>, k: Known): string {
  const askName = !k.who && !k.askedName;
  // تأیید پیش از ثبت: سؤال را عیناً بپرس
  if (r.status === "needs_confirmation" && typeof r.ask === "string") return reply(r.ask);
  if (r.error) {
    const free = Array.isArray(r.free_times) && r.free_times.length ? ` ساعت‌های خالی: ${toFaDigits((r.free_times as string[]).join("، "))}.` : "";
    const err = String(r.error);
    // خطاها خطاب به ایجنت نوشته شده‌اند؛ متن مناسب مشتری بساز
    if (/شماره/.test(err)) return reply("برای ثبت، لطفاً شماره‌ی موبایلتون رو بفرمایید.");
    if (name === "book_appointment") return reply(`متأسفانه ${err.split("؛")[0]}.${free} لطفاً زمان دیگه‌ای بفرمایید.`);
    return reply("متأسفانه الان ثبتش ممکن نشد. اگر بخواید شماره‌تون رو یادداشت می‌کنم تا همکارم تماس بگیره.");
  }
  switch (name) {
    case "search_cars": {
      const cars = (r.cars as CarLite[]) ?? [];
      if (cars.length === 1) {
        if (askName) return reply(`بله، ${describe(cars[0])}. اگه بخواید می‌تونید از نزدیک ببینیدش. ${ASK_NAME}`);
        if (!k.usage) {
          return reply(
            `بله، ${describe(cars[0])}. برای چه کاری بیشتر می‌خواید؟ که اگه گزینه‌ی مناسب‌تری هم داشتیم بگم، یا براتون وقت بازدید بذارم.`,
          );
        }
        return reply(`بله، ${describe(cars[0])}. دوست دارید از نزدیک ببینیدش؟ اگر بخواید براتون وقت بازدید می‌ذارم.`);
      }
      if (cars.length) {
        const [a, b] = cars;
        const head = `${toFaDigits(cars.length)} مورد داریم. ${describe(a)}.${b ? ` همچنین ${describe(b)}.` : ""}`;
        if (askName) return reply(`${head} هر کدوم رو بخواید می‌تونید از نزدیک ببینید. ${ASK_NAME}`);
        return reply(`${head} کدوم رو بیشتر می‌پسندید؟ اگر بخواید براتون وقت بازدید می‌ذارم.`);
      }
      // مدل خواسته‌شده نیست: مثل فروشنده، مشابهش را پیشنهاد بده
      const similar = ((r.similar_cars as CarLite[]) ?? []).slice(0, 3);
      if (similar.length) {
        const follow = !k.usage ? "برای چه کاری بیشتر می‌خواید؟ تا بگم کدومش به کارتون میاد." : askName ? ASK_NAME : "کدومش براتون جالب‌تره؟";
        return reply(
          `متأسفانه الان این مدل رو نداریم، ولی چند مورد مشابه دارم: ${listCars(similar)}. می‌تونید تشریف بیارید از نزدیک ببینید؛ اگه هم بخواید، با رسیدن خود این مدل خبرتون می‌کنیم. ${follow}`,
        );
      }
      if (r.requested_not_in_stock && !((r.alternatives_above_budget as unknown[]) ?? []).length) {
        return reply(
          "متأسفانه الان این مدل رو نداریم. برای چه کاری و با چه بودجه‌ای می‌خواید؟ تا از موجودی، مشابهش رو پیشنهاد بدم. اگه هم بخواید، با رسیدنش خبرتون می‌کنیم.",
        );
      }
      const alt = ((r.alternatives_above_budget as CarLite[]) ?? [])[0];
      return reply(
        `متأسفانه الان با این مشخصات خودرویی نداریم.${alt ? ` نزدیک‌ترین گزینه ${describe(alt)} هست.` : ""} اگر بخواید درخواستتون رو ثبت می‌کنم تا به محض رسیدن خودروی مناسب خبرتون کنیم.`,
      );
    }
    case "suggest_cars": {
      const list = (r.suggestions as (CarLite & { why?: string[] })[]) ?? [];
      if (!list.length) {
        const alt = ((r.alternatives_above_budget as CarLite[]) ?? [])[0];
        return reply(
          `با این شرایط الان خودرویی نداریم.${alt ? ` نزدیک‌ترین گزینه ${describe(alt)} هست.` : ""} اگر بخواید درخواستتون رو ثبت می‌کنم تا به محض رسیدن خودروی مناسب خبرتون کنیم.`,
        );
      }
      const lines = list.map((c, i) => `${["اول", "دوم", "سوم"][i]}، ${describe(c)}${c.why?.length ? `؛ ${c.why.slice(0, 2).join(" و ")}` : ""}.`);
      return reply(
        `با توجه به نیازتون این‌ها رو پیشنهاد می‌کنم: ${lines.join(" ")} اگر بخواید مقایسه‌شون می‌کنم، یا برای دیدن از نزدیک وقت بذاریم.${askName ? ` ${ASK_NAME}` : ""}`,
      );
    }
    case "compare_cars": {
      const diffs = (r.differences as string[]) ?? [];
      const missing = (r.not_recorded as { title: string; fields: string[] }[]) ?? [];
      const many = ((r.cars as unknown[]) ?? []).length > 2;
      return reply(
        `${diffs.slice(0, 4).join(" ") || "مشخصات این‌ها خیلی به هم نزدیکه."}${missing.length ? " بعضی جزئیات رو کارشناس فروشمون دقیق‌تر می‌گه." : ""} کدومش به نیازتون نزدیک‌تره؟ می‌تونید تشریف بیارید ${many ? "هر سه" : "هر دو"} رو از نزدیک ببینید.`,
      );
    }
    case "get_car_details": {
      const c = r.car as CarLite & { color?: string; body_status?: string };
      return reply(`${describe(c)}. رنگ ${c.color ?? "نامشخص"} و وضعیت بدنه ${c.body_status ?? "نامشخص"}. دوست دارید از نزدیک ببینیدش؟`);
    }
    case "save_customer_info":
      if (r.confirmed) return reply("ممنون، ثبت شد. اگر بخواید وقت بازدید هم هماهنگ می‌کنیم.");
      // فقط اسم (هنوز شماره نداده): خوشامد و سؤال بعدی فروش
      if (!r.phone) return reply(`${nice(k.who)} ${nextAfterName(k)}`);
      return reply(
        r.phone_spoken
          ? `ممنون، اطلاعاتتون ثبت شد. شماره‌ی ${k.chat ? toFaDigits(formatPhone(String(r.phone))) : String(r.phone_spoken)}، درسته؟ اگر بخواید وقت بازدید هم هماهنگ می‌کنیم.`
          : "ممنون، ثبت شد. لطفاً شماره‌ی موبایلتون رو هم بفرمایید.",
      );
    case "book_appointment":
      return reply(`وقت شما برای ${String(r.when_text)} ثبت شد. آدرس: ${String(r.address || "در پیامک ارسال می‌شود")}. پیامک تأیید هم براتون ارسال می‌شه.`);
    case "request_callback":
      return reply("درخواستتون ثبت شد. همکاران فروش به‌زودی باهاتون تماس می‌گیرن.");
    case "register_sell_request":
      return reply("مشخصات خودروتون ثبت شد. اگر بخواید برای کارشناسی حضوری وقت بذاریم، روز و ساعت مناسبتون رو بفرمایید.");
    default:
      return reply("انجام شد. کار دیگه‌ای هست که بتونم کمکتون کنم؟");
  }
}

/** روزهای پیش رو را از متن دستورالعمل سیستمی می‌خواند */
function daysFromPrompt(system: string): Record<string, string> {
  const map: Record<string, string> = {};
  for (const line of system.split("\n")) {
    const m = line.match(/^- (امروز |فردا |پس‌فردا )?(\S+) .*← (\d{4}-\d{2}-\d{2})/);
    if (!m) continue;
    const date = m[3];
    if (m[1]) map[normalizeFa(m[1].trim())] = date;
    if (!(normalizeFa(m[2]) in map)) map[normalizeFa(m[2])] = date;
  }
  return map;
}

function findDay(text: string, days: Record<string, string>): string | null {
  for (const key of ["پس فردا", "فردا", "امروز"]) if (text.includes(key) && days[key]) return days[key];
  // «شنبه» داخل «دوشنبه» هم هست: نام‌های بلندتر اول، بدون فاصله (پنج‌شنبه = پنجشنبه)
  const flat = text.replace(/\s/g, "");
  const keys = Object.keys(days).sort((a, b) => b.length - a.length);
  for (const k of keys) if (k && flat.includes(k.replace(/\s/g, ""))) return days[k];
  return null;
}

function findTime(text: string): string | null {
  const m = text.match(/ساعت\s*(\d{1,2})(?::(\d{2}))?/) ?? text.match(/ساعت\s*([آ-ی]+)/);
  if (!m) return null;
  let h = /^\d+$/.test(m[1]) ? Number(m[1]) : NUM_WORDS[m[1]] ?? NaN;
  if (!Number.isFinite(h)) return null;
  if (h < 8 && /(عصر|بعدازظهر|بعد از ظهر|شب)/.test(text)) h += 12;
  const min = m[2] ? Number(m[2]) : text.includes("نیم") ? 30 : 0;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function known(messages: ChatMessage[], system: string): Known {
  const userText = normalizeFa(
    messages
      .filter((m) => m.role === "user" && !/^\[(نتیجه‌ی ابزار|بررسی خودکار)/.test(m.content ?? ""))
      .map((m) => m.content ?? "")
      .join(" "),
  );
  return {
    who: knownName(messages, system),
    askedName: nameAsked(messages),
    usage: usageIn(userText).length > 0 || /"usage":"/.test(system),
    shown: /"last_results":\["/.test(system) || messages.some((m) => /^\[نتیجه‌ی ابزار (search_cars|suggest_cars)\]/.test(m.content ?? "")),
    chat: system.includes("نوع گفت‌وگو: گفت‌وگوی متنی"),
  };
}

export function mockChat(messages: ChatMessage[]): string {
  const system = messages.find((m) => m.role === "system")?.content ?? "";

  // خلاصه‌سازی پایان تماس
  if (system.startsWith("تو یک دستیار تحلیل تماس")) {
    const userText = messages[messages.length - 1]?.content ?? "";
    const first = userText.split("\n").find((l) => l.startsWith("مشتری:"))?.slice(7, 120) ?? "";
    const booked = /\[ثبت book_appointment/.test(userText) && !userText.includes("متأسفانه");
    return JSON.stringify({
      summary: `(حالت نمایشی) مشتری تماس گرفت${first ? ` و گفت: «${first}»` : ""}.${booked ? " وقت بازدید ثبت شد." : ""}`,
      interest_level: booked ? "hot" : "warm",
    });
  }

  const last = lastNonSystem(messages);
  if (!last) return reply("سلام، بفرمایید.");
  const content = last.content ?? "";

  // پاسخ به نتیجه‌ی ابزار
  const toolMatch = content.match(/^\[نتیجه‌ی ابزار (\w+)\]: ([\s\S]*)$/);
  if (last.role === "user" && toolMatch) {
    let r: Record<string, unknown> = {};
    try {
      r = JSON.parse(toolMatch[2].replace(/…$/, ""));
    } catch {
      /* نتیجه‌ی بریده‌شده */
    }
    return replyToToolResult(toolMatch[1], r, known(messages, system));
  }

  const text = normalizeFa(content);
  const prevAssistant = assistantText(messages.slice(0, messages.lastIndexOf(last)).reverse().find((m) => m.role !== "system"));
  const justAskedName = NAME_ASKED.test(prevAssistant);
  const who = knownName(messages, system);
  const knownPhone = system.match(/"customer_phone":"(\d+)"/)?.[1] ?? system.match(/شماره‌ی تماس‌گیرنده: (0\d{10})/)?.[1];
  const lastResults = system.match(/"last_results":\[([^\]]*)\]/)?.[1]?.match(/"([^"]+)"/)?.[1];

  if (/^(نه|نخیر|خیر)(\s|$)|اشتباه|درست نیست/.test(text) && system.includes("درست نیست؛ چیزی ثبت نشد")) {
    return reply("ببخشید. لطفاً اطلاعات درست رو دوباره بفرمایید.");
  }

  if (/(خداحافظ|خدانگهدار|کاری ندارم|فعلا کاری|بای)/.test(text)) {
    return reply("خواهش می‌کنم، ممنون از تماستون. روز خوبی داشته باشید، خدانگهدار.", true);
  }

  // صداقت: هیچ‌وقت ادعای انسان بودن نکن
  if (ASK_HUMAN.test(text)) {
    return reply(
      "من دستیار هوشمند نمایشگاه هستم، نه یک شخص؛ ولی موجودی و قیمت‌ها رو دقیق دارم. اگر ترجیح می‌دید با همکار فروشم صحبت کنید، شماره‌تون رو بفرمایید تا تماس بگیره. دنبال چه خودرویی هستید؟",
    );
  }

  const phone = text.match(/(?:\+?98|0)?9\d{9}/)?.[0];
  if (phone) {
    const name = nameFrom(content, justAskedName)?.name ?? who?.name;
    return tool("save_customer_info", {
      phone,
      ...(name ? { name } : {}),
      ...(NOTIFY_OFFERED.test(prevAssistant) ? { notify_when_available: true } : {}),
    });
  }

  // «باشه» به پیشنهاد «با رسیدنش خبرتون کنیم»
  if (YES.test(text) && NOTIFY_OFFERED.test(prevAssistant)) {
    if (knownPhone) {
      return tool("save_customer_info", { phone: knownPhone, notify_when_available: true, ...(who ? { name: who.name } : {}) });
    }
    return reply(
      who
        ? "حتماً. شماره‌ی موبایلتون رو بفرمایید تا به محض رسیدنش خبرتون کنیم."
        : "حتماً. اسم و شماره‌ی موبایلتون رو بفرمایید تا به محض رسیدنش خبرتون کنیم.",
    );
  }

  // جواب «اسم شریفتون؟»: اسم ثبت شود (بدون شماره هم) و گفت‌وگو ادامه پیدا کند
  if (justAskedName) {
    const n = nameFrom(content, true);
    const more = parseAmounts(content).some((a) => a >= 1e7) || BRANDS.some((b) => text.includes(b)) || usageIn(text).length > 0;
    if (n && !more) return tool("save_customer_info", { name: n.name });
  }

  // تخفیف و قیمت نهایی: قول نده، به کارشناس و بازدید حضوری ارجاع بده
  if (/(تخفیف|اخرش چند|اخرین قیمت|کمتر میدی|کمترش|اخرش)/.test(text)) {
    return reply(
      "قیمت‌ها همونیه که گفتم؛ تخفیف و قیمت نهایی رو من نمی‌تونم قول بدم و کارشناس فروشمون حضوری با شما صحبت می‌کنه. اگر بخواید یه وقت بازدید بذاریم تا خودرو رو از نزدیک ببینید و با همکارم صحبت کنید.",
    );
  }

  // سؤالی که داده‌اش در سیستم نیست: حدس نزن، به کارشناس ارجاع بده
  if (NO_DATA.test(text)) {
    if (!knownPhone) {
      return reply(
        "اطلاعات دقیق این مورد رو در سیستم ندارم و نمی‌خوام چیز نادرستی بگم؛ کارشناس فروشمون دقیق جواب می‌ده. شماره‌تون رو بفرمایید تا باهاتون تماس بگیرن.",
      );
    }
    return tool("request_callback", { reason: content.slice(0, 200) });
  }

  if (/(فروشنده|مدیر|اپراتور|کارشناس فروش|ادم|انسان|باهام تماس)/.test(text)) {
    if (!knownPhone) return reply("حتماً. لطفاً شماره‌ی موبایلتون رو بفرمایید تا همکارم باهاتون تماس بگیره.");
    return tool("request_callback", { reason: content.slice(0, 200) });
  }

  if (/(بفروشم|فروش ماشینم|ماشینم رو|ماشین خودم|معاوضه)/.test(text)) {
    const brand = BRANDS.find((b) => text.includes(b));
    if (!brand) return reply("چه خودرویی دارید؟ لطفاً برند، مدل، سال ساخت و کارکردش رو بفرمایید.");
    const after = text.split(brand)[1]?.trim().split(" ")[0] ?? "";
    return tool("register_sell_request", { brand, model: after || brand, trade_in: text.includes("معاوضه") });
  }

  const days = daysFromPrompt(system);
  if (/(وقت(?! بخیر)|بازدید|بیام|تست|حضوری|ببینم|نوبت)/.test(text)) {
    const date = findDay(text, days);
    const time = findTime(text);
    if (!date || !time) return reply("حتماً. چه روزی و چه ساعتی براتون مناسبه؟");
    if (!knownPhone) return reply("برای ثبت وقت، لطفاً شماره‌ی موبایلتون رو بفرمایید.");
    return tool("book_appointment", {
      date,
      time,
      kind: text.includes("تست") ? "test_drive" : "visit",
      ...(lastResults ? { car_code: lastResults } : {}),
    });
  }

  if (/(مقایسه|کدوم بهتره|کدام بهتر|فرقشون|فرق این|تفاوت)/.test(text)) return tool("compare_cars", {});

  // پیام‌های قبلی مشتری در همین گفت‌وگو (برای بودجه و کاربردی که قبلاً گفته)
  const earlier = messages
    .slice(0, messages.lastIndexOf(last))
    .filter((m) => m.role === "user" && !/^\[(نتیجه‌ی ابزار|بررسی خودکار)/.test(m.content ?? ""))
    .map((m) => m.content ?? "");
  const amounts = parseAmounts(content).filter((a) => a >= 1e7);
  const usageNow = usageIn(text);
  const usageBefore = usageIn(normalizeFa(earlier.join(" ")));
  const prefs = ["کم مصرف", "مصرف", "نقد", "نگهداری", "قطعات", "ایمنی", "جادار", "راحت"].filter((w) => text.includes(w));
  const asksAdvice = /(پیشنهاد|چی دارین|چی داری|چی خوبه)/.test(text);
  const invName = nameIn(text, inventoryNames(system));
  const noBrand = !BRANDS.some((b) => text.includes(b)) && !invName;
  if (noBrand && (usageNow.length || prefs.length || asksAdvice || (amounts.length && usageBefore.length))) {
    const budget = amounts.length ? amounts : earlier.flatMap((e) => parseAmounts(e)).filter((a) => a >= 1e7).slice(-1);
    const usage = [...new Set([...usageBefore, ...usageNow])];
    // مشاور اول نیاز را می‌فهمد: بدون بودجه پیشنهاد نده، بپرس
    if (!budget.length) {
      return reply(
        usage.length
          ? "حتماً کمکتون می‌کنم. بودجه‌تون حدوداً چقدره؟ تا از موجودی بهترین گزینه‌ها رو براتون پیدا کنم."
          : "حتماً. بودجه‌تون حدوداً چقدره و بیشتر برای چه کاری می‌خواید، شهری، خانوادگی یا کار؟",
      );
    }
    const args: Record<string, unknown> = {};
    if (budget.length >= 2) {
      args.budget_min = Math.min(...budget);
      args.budget_max = Math.max(...budget);
    } else args.budget_max = budget[0];
    if (usage.length) args.usage = usage.join("، ");
    if (prefs.length) args.priorities = prefs.join("، ");
    return tool("suggest_cars", args);
  }
  const brandWords = BRANDS.filter((b) => text.includes(b));
  const modelNum = text.match(/\b(206|207|405|131|111|5|7)\b/)?.[1];
  const body = ["شاسی بلند", "سدان", "هاچبک", "کراس اوور", "وانت"].find((b) => text.includes(b));
  const gearbox = text.includes("اتومات") ? "اتوماتیک" : text.includes("دنده ای") ? "دنده ای" : undefined;
  const condition = text.includes("صفر") ? "صفر" : text.includes("کارکرده") ? "کارکرده" : undefined;
  if (amounts.length || brandWords.length || invName || body || gearbox) {
    const args: Record<string, unknown> = {};
    if (invName) args.query = invName;
    else if (brandWords.length) args.query = [brandWords[0], modelNum].filter(Boolean).join(" ");
    if (amounts.length >= 2) {
      args.budget_min = Math.min(...amounts);
      args.budget_max = Math.max(...amounts);
    } else if (amounts.length === 1) args.budget_max = amounts[0];
    if (body) args.body_type = body;
    if (gearbox) args.gearbox = gearbox;
    if (condition) args.condition = condition;
    return tool("search_cars", args);
  }

  if (text.includes("سلام")) {
    if (!who && !nameAsked(messages)) return reply("سلام، خوش اومدید، در خدمتم. با کی صحبت می‌کنم؟");
    return reply("سلام، خوش اومدید. دنبال چه خودرویی هستید و بیشتر برای چه کاری می‌خواید؟");
  }
  return reply("متوجه شدم. برای اینکه بهتر راهنمایی‌تون کنم، بودجه‌تون حدوداً چقدره و دنبال چه نوع خودرویی هستید؟");
}
