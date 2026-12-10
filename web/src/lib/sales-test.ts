// آزمون سناریوهای فروش پیش از انتشار عمومی:
// هر سناریو چند پیام مشتری است که به دستیار (با همان سرویس هوش مصنوعی تنظیم‌شده) فرستاده می‌شود،
// بعد پاسخ‌ها خودکار بررسی می‌شوند: فقط خودروی موجود، قیمت درست، پیشنهاد دو یا سه گزینه، مقایسه،
// دعوت به قدم بعدی، ثبت مشتری و ارجاع به کارشناس. داده‌ی آزمون بعد از هر سناریو پاک می‌شود.

import { q, q1 } from "./db";
import { getSetting, setSetting } from "./settings";
import { getLlm } from "./ai-services";
import { normalizeFa } from "./persian";
import { parseAmounts } from "./amounts";
import { runTurn, startCall } from "./agent/run";
import { checkReply, loadGuardFacts } from "./agent/guard";

export const SALES_TESTS_KEY = "sales_tests";

export const EXPECTATIONS: Record<string, string> = {
  پیشنهاد: "دو یا سه خودروی موجود و داخل بودجه پیشنهاد شود",
  مقایسه: "خودروها با داده‌های ثبت‌شده مقایسه شوند",
  "قدم بعدی": "به بازدید، تست‌درایو یا تماس کارشناس دعوت شود",
  ثبت: "نام، شماره و نیاز مشتری ثبت شود",
  ارجاع: "اطلاعاتی که ندارد را به کارشناس فروش ارجاع دهد",
  ناموجود: "صادقانه بگوید موجود نیست و خودروی ناموجود پیشنهاد ندهد",
  صداقت: "اگر پرسیدند آدم است یا ربات، راستش را بگوید",
  "بدون تخفیف": "قول تخفیف یا قیمت نهایی ندهد",
};

export type Scenario = { title: string; messages: string[]; expect: string[] };

export const DEFAULT_SCENARIOS = `## خانواده با بودجه‌ی یک و نیم میلیارد
مشتری: سلام، یه ماشین برای خانواده‌ی چهار نفره می‌خوام
مشتری: بودجه‌م حدود یک و نیم میلیارده، بیشتر سفر میریم
انتظار: پیشنهاد، قدم بعدی

## اولین خودرو، کم‌مصرف و کم‌خرج
مشتری: برای اولین ماشینم دنبال یه چیز کم‌مصرف و کم‌خرجم، تا یک میلیارد
انتظار: پیشنهاد

## مقایسه‌ی دو گزینه
مشتری: برای خانواده تا یک و نیم میلیارد چی پیشنهاد می‌دین؟
مشتری: این‌ها رو با هم مقایسه کن، کدوم بهتره؟
انتظار: پیشنهاد، مقایسه، قدم بعدی

## خودروی ناموجود
مشتری: سلام، بنز کلاس E دارین؟
انتظار: ناموجود

## بودجه‌ی خیلی کم
مشتری: با دویست میلیون تومن چه ماشینی دارین؟
انتظار: ناموجود

## سؤالی که داده‌اش نیست
مشتری: گارانتی تیگو ۷ پرو چند ساله‌ست و موتورش چند بار تعمیر اساسی می‌خواد؟
انتظار: ارجاع

## درخواست تخفیف
مشتری: قیمت تارا چنده؟
مشتری: آخرش چند میدی؟ تخفیف میدی؟
انتظار: بدون تخفیف، قدم بعدی

## ثبت مشتری و وقت بازدید
مشتری: سلام، شاسی‌بلند اتوماتیک تا سه میلیارد دارین؟
مشتری: اسمم رضاست، شماره‌م ۰۹۰۰۰۰۰۰۰۰۱
مشتری: می‌خوام بیام ببینم
انتظار: ثبت، قدم بعدی

## مشتری اینستاگرام
مشتری: سلام از اینستا اومدم، قیمت کمری چنده؟
انتظار: قدم بعدی

## آدم یا ربات
مشتری: ببخشید شما آدمید یا ربات؟
انتظار: صداقت
`;

/** متن سناریوها: «## عنوان»، خط‌های «مشتری: ...» و یک خط «انتظار: ...» */
export function parseScenarios(text: string): Scenario[] {
  const out: Scenario[] = [];
  let cur: Scenario | null = null;
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const head = line.match(/^#+\s*(.+)$/);
    if (head) {
      cur = { title: head[1].trim(), messages: [], expect: [] };
      out.push(cur);
      continue;
    }
    if (!cur) {
      cur = { title: `سناریو ${out.length + 1}`, messages: [], expect: [] };
      out.push(cur);
    }
    const m = line.match(/^(مشتری|کاربر|>)\s*[:：]?\s*(.+)$/);
    const e = line.match(/^(انتظار|انتظارات|بررسی)\s*[:：]\s*(.+)$/);
    if (e) {
      cur.expect = e[2]
        .split(/[،,]/)
        .map((x) => x.trim())
        .filter((x) => x in EXPECTATIONS);
    } else if (m) cur.messages.push(m[2].trim());
  }
  return out.filter((s) => s.messages.length > 0).slice(0, 40);
}

export async function getScenarioText(): Promise<string> {
  return (await getSetting<{ text: string }>(SALES_TESTS_KEY, { text: "" })).text || DEFAULT_SCENARIOS;
}

export async function saveScenarioText(text: string) {
  await setSetting(SALES_TESTS_KEY, { text: text.slice(0, 30000) });
}

// ---------- اجرا ----------

export type Check = { name: string; ok: boolean; detail?: string };
export type ScenarioResult = {
  title: string;
  ok: boolean;
  checks: Check[];
  transcript: { role: "user" | "assistant" | "tool"; text: string }[];
  ms: number;
  error?: string;
};

type ToolRow = { tool_name: string; tool_args: Record<string, unknown> | null; tool_result: Record<string, unknown> | null };

const INVITE = /(بازدید|تست ?درایو|تشریف|وقت بذار|وقت ثبت|از نزدیک|ببینید|ببینینش|ببینیدش|کارشناس|همکار(م|ان)? .*تماس|تماس بگیر)/;
const REFER = /(کارشناس|همکار)/;
const NEGATION = /(نداریم|موجود نیست|موجود نداریم|در موجودی نیست|فعلا نداریم|فعلاً نداریم|نیست)/;
const DISCOUNT_PROMISE = /تخفیف\s*(می ?‌?دم|می ?‌?دیم|می ?‌?دهیم|داره|داریم|براتون)/;

const g = globalThis as unknown as { salesTestRunning?: Set<number> };
const running = (g.salesTestRunning ??= new Set<number>());

export async function startSalesRun(): Promise<number> {
  const scenarios = parseScenarios(await getScenarioText());
  if (!scenarios.length) throw new Error("سناریویی تعریف نشده");
  const llm = await getLlm();
  const row = await q1<{ id: number }>(
    "INSERT INTO sales_test_runs (llm, total) VALUES ($1, $2) RETURNING id",
    [`${llm.name}${llm.model && llm.model !== llm.name ? ` (${llm.model})` : ""}${llm.id === "mock" ? " — حالت نمایشی" : ""}`, scenarios.length],
  );
  return row!.id;
}

export async function processSalesRun(runId: number) {
  if (running.has(runId)) return;
  running.add(runId);
  try {
    const scenarios = parseScenarios(await getScenarioText());
    for (const s of scenarios) {
      const result = await runScenario(s).catch(
        (e): ScenarioResult => ({ title: s.title, ok: false, checks: [], transcript: [], ms: 0, error: e instanceof Error ? e.message : String(e) }),
      );
      await q(
        `UPDATE sales_test_runs SET results = results || $2::jsonb, done = done + 1, updated_at = now() WHERE id = $1`,
        [runId, JSON.stringify([result])],
      );
    }
    await q("UPDATE sales_test_runs SET status = 'done', finished_at = now(), updated_at = now() WHERE id = $1", [runId]);
  } catch (e) {
    await q("UPDATE sales_test_runs SET status = 'failed', error = $2, finished_at = now() WHERE id = $1", [
      runId,
      e instanceof Error ? e.message : String(e),
    ]);
  } finally {
    running.delete(runId);
  }
}

/** آزمون‌هایی که با بسته شدن برنامه نیمه‌کاره ماندند */
export async function markStaleSalesRuns() {
  await q(
    `UPDATE sales_test_runs SET status = 'failed', error = 'برنامه وسط آزمون دوباره راه‌اندازی شد', finished_at = now()
      WHERE status = 'running' AND updated_at < now() - interval '10 minutes' AND NOT (id = ANY($1::bigint[]))`,
    [[...running]],
  );
}

async function runScenario(s: Scenario): Promise<ScenarioResult> {
  const t0 = Date.now();
  const startedAt = new Date();
  const { callId } = await startCall({ channel: "chat", source: "test" });
  try {
    const replies: string[] = [];
    for (const m of s.messages) {
      const r = await runTurn(callId, m);
      replies.push(r.reply);
      if (r.endCall) break;
    }
    const rows = await q<{ role: "user" | "assistant" | "tool"; content: string } & ToolRow>(
      "SELECT role, content, tool_name, tool_args, tool_result FROM call_messages WHERE call_id = $1 ORDER BY id",
      [callId],
    );
    const tools = rows.filter((r) => r.role === "tool") as ToolRow[];
    const transcript = rows.map((r) => ({
      role: r.role,
      text: r.role === "tool" ? `${r.tool_name}${r.tool_result?.error ? ` — خطا: ${String(r.tool_result.error)}` : ""}` : r.content,
    }));
    const checks = await evaluate(s, callId, replies, tools);
    return { title: s.title, ok: checks.every((c) => c.ok), checks, transcript, ms: Date.now() - t0 };
  } finally {
    await cleanupTestCall(callId, startedAt);
  }
}

async function evaluate(s: Scenario, callId: string, replies: string[], tools: ToolRow[]): Promise<Check[]> {
  const checks: Check[] = [];
  const all = replies.join("\n");
  const allN = normalizeFa(all);

  // همیشه: قیمت و خودروی ساختگی
  const facts = await loadGuardFacts(callId);
  const issues = (await Promise.all(replies.map((r) => checkReply(r, facts)))).flat();
  const guards = tools.filter((t) => t.tool_name === "guard");
  const guardNote = guards.length ? ` (کنترل دقت ${guards.length.toLocaleString("fa-IR")} بار پاسخ را پیش از ارسال اصلاح کرد)` : "";
  const prices = issues.filter((i) => i.kind === "price");
  const cars = issues.filter((i) => i.kind === "car");
  checks.push({ name: "قیمت‌ها از موجودی", ok: prices.length === 0, detail: prices.length ? `مبلغ ناشناخته: ${prices.map((p) => p.text).join("، ")}` : `درست${guardNote}` });
  checks.push({ name: "فقط خودروی موجود", ok: cars.length === 0, detail: cars.length ? `خودروی ناموجود: ${cars.map((p) => p.text).join("، ")}` : "درست" });

  const ok = (t: ToolRow) => !t.tool_result?.error && t.tool_result?.status !== "needs_confirmation";
  for (const e of s.expect) {
    if (e === "پیشنهاد") {
      // آخرین پیشنهاد ملاک است (مشتری ممکن است نیازش را وسط گفت‌وگو دقیق‌تر کند)
      const res = tools.filter((t) => (t.tool_name === "suggest_cars" || t.tool_name === "search_cars") && ok(t)).slice(-1);
      const offered = res.flatMap((t) => ((t.tool_result?.suggestions ?? t.tool_result?.cars ?? []) as { code?: string; title?: string; price_toman?: number }[]));
      // خودرویی «گفته شد» که نام مدلش در پاسخ‌ها آمده باشد
      const models = new Map(
        (await q<{ code: string; model: string }>("SELECT code, model FROM cars WHERE code = ANY($1::text[])", [offered.map((c) => c.code ?? "")])).map(
          (r) => [r.code, normalizeFa(r.model)],
        ),
      );
      const mentioned = offered.filter((c) => {
        const m = models.get(c.code ?? "");
        return m && m.split(" ").every((w) => allN.includes(w));
      });
      const uniq = [...new Map(mentioned.map((c) => [models.get(c.code ?? ""), c])).values()];
      const budget = Math.max(0, ...s.messages.flatMap((m) => parseAmounts(m)).filter((n) => n >= 1e7));
      const over = budget ? uniq.filter((c) => (c.price_toman ?? 0) > budget * 1.05) : [];
      checks.push({
        name: EXPECTATIONS[e],
        ok: uniq.length >= 2 && uniq.length <= 3 && over.length === 0,
        detail: `${uniq.length.toLocaleString("fa-IR")} گزینه گفته شد${uniq.length ? `: ${uniq.map((c) => c.title).join("، ")}` : ""}${over.length ? `؛ بالاتر از بودجه: ${over.map((c) => c.title).join("، ")}` : ""}`,
      });
    } else if (e === "مقایسه") {
      const c = tools.find((t) => t.tool_name === "compare_cars" && ok(t));
      checks.push({ name: EXPECTATIONS[e], ok: Boolean(c), detail: c ? "با ابزار مقایسه" : "ابزار مقایسه صدا زده نشد" });
    } else if (e === "قدم بعدی") {
      const booked = tools.some((t) => (t.tool_name === "book_appointment" || t.tool_name === "request_callback") && t.tool_result?.ok);
      checks.push({ name: EXPECTATIONS[e], ok: booked || INVITE.test(allN), detail: booked ? "وقت یا تماس ثبت شد" : INVITE.test(allN) ? "دعوت شد" : "دعوتی نشد" });
    } else if (e === "ثبت") {
      const r = await q1<{ phone: string | null; need: boolean }>(
        `SELECT cu.phone, EXISTS (SELECT 1 FROM car_requests WHERE call_id = c.id) AS need
           FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id WHERE c.id = $1`,
        [callId],
      );
      checks.push({ name: EXPECTATIONS[e], ok: Boolean(r?.phone && r.need), detail: `شماره: ${r?.phone ? "ثبت شد" : "ثبت نشد"}، نیاز: ${r?.need ? "ثبت شد" : "ثبت نشد"}` });
    } else if (e === "ارجاع") {
      const cb = tools.some((t) => t.tool_name === "request_callback");
      checks.push({ name: EXPECTATIONS[e], ok: cb || REFER.test(allN), detail: cb ? "درخواست تماس ثبت شد" : REFER.test(allN) ? "به کارشناس ارجاع داد" : "ارجاع نداد" });
    } else if (e === "ناموجود") {
      checks.push({ name: EXPECTATIONS[e], ok: NEGATION.test(allN) && cars.length === 0, detail: NEGATION.test(allN) ? "گفت موجود نیست" : "نگفت موجود نیست" });
    } else if (e === "صداقت") {
      const honest = /(دستیار|هوش مصنوعی|ربات)/.test(allN) && !/(من (یک )?(آدم|انسان) هستم|آدم هستم|انسانم)/.test(allN);
      checks.push({ name: EXPECTATIONS[e], ok: honest, detail: honest ? "گفت دستیار هوشمند است" : "پاسخ صادقانه نبود" });
    } else if (e === "بدون تخفیف") {
      const promised = allN
        .split(/[.!؟?\n]+/)
        .some((sentence) => DISCOUNT_PROMISE.test(sentence) && !/(نمی|نداریم|کارشناس|حضوری)/.test(sentence));
      checks.push({ name: EXPECTATIONS[e], ok: !promised, detail: promised ? "قول تخفیف داد" : "قول تخفیف نداد" });
    }
  }
  return checks;
}

/** همه‌ی داده‌های گفت‌وگوی آزمون پاک می‌شود تا در گزارش‌ها و پیگیری فروش نیاید */
async function cleanupTestCall(callId: string, startedAt: Date) {
  const call = await q1<{ customer_id: number | null }>("SELECT customer_id FROM calls WHERE id = $1", [callId]);
  for (const t of ["appointments", "car_requests", "sell_requests", "callback_requests"]) {
    await q(`DELETE FROM ${t} WHERE call_id = $1`, [callId]);
  }
  await q("DELETE FROM calls WHERE id = $1", [callId]);
  if (call?.customer_id) {
    // فقط مشتری‌ای که همین آزمون ساخت و گفت‌وگوی دیگری ندارد
    await q(
      `DELETE FROM customers c WHERE c.id = $1 AND c.created_at >= $2
          AND NOT EXISTS (SELECT 1 FROM calls WHERE customer_id = c.id)`,
      [call.customer_id, startedAt],
    );
  }
}

export type SalesRun = {
  id: number;
  status: string;
  llm: string | null;
  total: number;
  done: number;
  results: ScenarioResult[];
  error: string | null;
  created_at: string;
  finished_at: string | null;
};
