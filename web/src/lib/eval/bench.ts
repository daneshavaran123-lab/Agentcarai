// اجرای آزمون گفتار روی نمونه‌ها: هر موتور (و حالت ترکیبی) روی همه‌ی نمونه‌ها، در پس‌زمینه

import { q, q1 } from "../db";
import { listSttEngines, sttById } from "../ai-services";
import { sttVocabulary, understandCarNames } from "../cars/names";
import { recognize } from "../stt-hybrid";
import { phoneSimulate } from "./audio";
import { cer, checkCar, percentile, wer, type CarOutcome } from "./metrics";

export const HYBRID = "hybrid";

export const RUN_STATUS: Record<string, string> = { running: "در حال اجرا", done: "تمام شد", failed: "ناتمام", stopped: "متوقف" };

export type RunOptions = { phone?: boolean; snr?: number | null; tag?: string | null };

const g = globalThis as unknown as { evalRunning?: Set<number> };
const running = (g.evalRunning ??= new Set<number>());

export async function engineChoices(): Promise<{ id: string; name: string }[]> {
  const list = (await listSttEngines()).map((e) => ({ id: e.id, name: e.name }));
  return list.length ? [...list, { id: HYBRID, name: "ترکیبی (اصلی + دوم)" }] : [];
}

export async function startRun(name: string, engines: string[], options: RunOptions): Promise<number> {
  const valid = new Set((await engineChoices()).map((e) => e.id));
  const chosen = [...new Set(engines)].filter((e) => valid.has(e));
  if (!chosen.length) throw new Error("حداقل یک موتور انتخاب کنید");
  const tag = options.tag?.trim() || null;
  const n = await q1<{ n: number }>(
    "SELECT count(*)::int AS n FROM eval_samples WHERE ($1::text IS NULL OR tags ILIKE '%' || $1 || '%')",
    [tag],
  );
  if (!n?.n) throw new Error(tag ? "نمونه‌ای با این برچسب نیست" : "هنوز نمونه‌ای اضافه نشده است");
  const snr = options.snr != null && Number.isFinite(Number(options.snr)) ? Math.max(-5, Math.min(40, Number(options.snr))) : null;
  const row = await q1<{ id: number }>(
    "INSERT INTO eval_runs (name, engines, options, total) VALUES ($1, $2, $3, $4) RETURNING id",
    [name.trim().slice(0, 80) || null, JSON.stringify(chosen), JSON.stringify({ phone: !!options.phone, snr, tag }), n.n * chosen.length],
  );
  return row!.id;
}

/** آزمون‌هایی که سرور وسطشان خاموش شد */
export async function markStaleRuns() {
  const ids = [...running];
  await q(
    `UPDATE eval_runs SET status = 'failed', error = 'آزمون نیمه‌کاره ماند (سرور دوباره راه‌اندازی شد)؛ «ادامه» را بزنید'
      WHERE status = 'running' AND updated_at < now() - interval '5 minutes' AND NOT (id = ANY($1::bigint[]))`,
    [ids],
  );
}

async function canonical(name: string, cache: Map<string, string>) {
  if (!cache.has(name)) {
    const u = await understandCarNames(name);
    const m = u.matches.at(-1);
    cache.set(name, m && m.names.length === 1 ? m.names[0] : name);
  }
  return cache.get(name)!;
}

type Sample = { id: number; audio: Buffer; mime: string; reference: string; expected_car: string | null };

async function runOne(runId: number, engine: string, s: Sample, opts: RunOptions, cache: Map<string, string>) {
  let audio = s.audio;
  let mime = s.mime;
  if (opts.phone || opts.snr != null) {
    const sim = phoneSimulate(s.audio, { phone: opts.phone, snr: opts.snr, seed: s.id });
    if (sim) {
      audio = sim;
      mime = "audio/wav";
    }
  }
  const filename = `sample-${s.id}.${mime.includes("wav") ? "wav" : "audio"}`;
  let text = "";
  let ms = 0;
  let confidence: number | null = null;
  let error: string | null = null;
  let detail: Record<string, unknown> | null = null;
  let extraMaybe: string[] = [];
  try {
    if (engine === HYBRID) {
      const r = await recognize(audio, mime, filename);
      text = r.text;
      ms = r.ms;
      detail = r.detail as unknown as Record<string, unknown>;
      const used = r.detail.used === "secondary" ? r.detail.secondary : r.detail.primary;
      confidence = used?.confidence ?? null;
      if (!text && used?.error) error = used.error;
      if (r.detail.cars === "conflict") extraMaybe = r.detail.conflictCars ?? [];
    } else {
      const eng = await sttById(engine);
      if (!eng) throw new Error("موتور پیدا نشد");
      const { names, prompt } = await sttVocabulary();
      const t0 = Date.now();
      const r = await eng.transcribe(audio, mime, filename, { vocab: names, prompt });
      ms = Date.now() - t0;
      text = r.text.trim();
      confidence = r.confidence ?? null;
    }
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 300) : "خطا";
  }
  const u = text ? await understandCarNames(text) : null;
  const refText = s.reference ? (await understandCarNames(s.reference)).text : "";
  const car = s.expected_car ? checkCar(await canonical(s.expected_car, cache), u, extraMaybe) : null;
  await q(
    `INSERT INTO eval_results (run_id, sample_id, engine, text, confidence, ms, error, cer, wer, cars, maybe, outcome, detail)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT DO NOTHING`,
    [
      runId, s.id, engine, text, confidence, ms, error,
      refText ? cer(refText, u?.text ?? text) : null,
      refText ? wer(refText, u?.text ?? text) : null,
      car?.cars ?? null, car?.maybe ?? null, car?.outcome ?? null,
      detail ? JSON.stringify(detail) : null,
    ],
  );
}

/** اجرای آزمون (نتیجه‌های ثبت‌شده دوباره اجرا نمی‌شوند؛ پس «ادامه» بعد از قطع هم کار می‌کند) */
export async function processRun(runId: number, concurrency = Number(process.env.EVAL_CONCURRENCY || 3) || 3) {
  if (running.has(runId)) return;
  running.add(runId);
  try {
    const run = await q1<{ engines: string[]; options: RunOptions; status: string }>("SELECT engines, options, status FROM eval_runs WHERE id = $1", [runId]);
    if (!run) return;
    await q("UPDATE eval_runs SET status = 'running', error = NULL, updated_at = now() WHERE id = $1", [runId]);
    const tag = run.options.tag ?? null;
    const samples = await q<{ id: number }>(
      "SELECT id FROM eval_samples WHERE ($1::text IS NULL OR tags ILIKE '%' || $1 || '%') ORDER BY id",
      [tag],
    );
    const done = new Set(
      (await q<{ k: string }>("SELECT sample_id || ':' || engine AS k FROM eval_results WHERE run_id = $1", [runId])).map((r) => r.k),
    );
    const tasks = samples.flatMap((s) => run.engines.map((e) => ({ sample: s.id, engine: e }))).filter((t) => !done.has(`${t.sample}:${t.engine}`));
    await q("UPDATE eval_runs SET total = $2, done = $3 WHERE id = $1", [runId, samples.length * run.engines.length, done.size]);
    const cache = new Map<string, string>();
    let stopped = false;
    let next = 0;
    let sinceCheck = 0;
    const worker = async () => {
      while (!stopped && next < tasks.length) {
        const t = tasks[next++];
        const s = await q1<Sample>("SELECT id, audio, mime, reference, expected_car FROM eval_samples WHERE id = $1", [t.sample]);
        if (s) await runOne(runId, t.engine, s, run.options, cache);
        await q("UPDATE eval_runs SET done = done + 1, updated_at = now() WHERE id = $1", [runId]);
        if (++sinceCheck >= 5) {
          sinceCheck = 0;
          const st = await q1<{ status: string }>("SELECT status FROM eval_runs WHERE id = $1", [runId]);
          if (st?.status === "stopped") stopped = true;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, concurrency)) }, worker));
    await q(
      `UPDATE eval_runs SET status = CASE WHEN status = 'stopped' THEN 'stopped' ELSE 'done' END, finished_at = now(), updated_at = now() WHERE id = $1`,
      [runId],
    );
  } catch (e) {
    console.error("eval run failed", e);
    await q("UPDATE eval_runs SET status = 'failed', error = $2, updated_at = now() WHERE id = $1", [
      runId,
      e instanceof Error ? e.message.slice(0, 300) : "خطا",
    ]).catch(() => {});
  } finally {
    running.delete(runId);
  }
}

// ---------- گزارش ----------

export type ResultRow = {
  sample_id: number;
  engine: string;
  text: string;
  confidence: number | null;
  ms: number | null;
  error: string | null;
  cer: number | null;
  wer: number | null;
  cars: string[] | null;
  maybe: string[] | null;
  outcome: CarOutcome | null;
  detail: { secondary?: unknown; cars?: string } | null;
  reference: string;
  expected_car: string | null;
  tags: string | null;
};

export type EngineStats = {
  engine: string;
  n: number;
  errors: number;
  empty: number;
  cer: number | null;
  wer: number | null;
  withCar: number;
  outcomes: Record<CarOutcome, number>;
  /** نسبت نام درست (بدون پرسش) */
  carAccuracy: number | null;
  /** نسبت نام درست، چه مستقیم چه بعد از پرسیدن از مشتری */
  carResolved: number | null;
  /** نسبت نام اشتباه بدون ابهام (پیش از بازخوانی) */
  wrongRate: number | null;
  p50: number | null;
  p90: number | null;
  confidence: number | null;
  rechecked: number;
};

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => typeof x === "number" && Number.isFinite(x));
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};

export function engineStats(engine: string, rows: ResultRow[]): EngineStats {
  const outcomes: Record<CarOutcome, number> = { correct: 0, asked: 0, asked_wrong: 0, wrong: 0, missed: 0 };
  for (const r of rows) if (r.outcome) outcomes[r.outcome]++;
  const withCar = rows.filter((r) => r.outcome).length;
  return {
    engine,
    n: rows.length,
    errors: rows.filter((r) => r.error).length,
    empty: rows.filter((r) => !r.error && !r.text).length,
    cer: avg(rows.map((r) => r.cer)),
    wer: avg(rows.map((r) => r.wer)),
    withCar,
    outcomes,
    carAccuracy: withCar ? outcomes.correct / withCar : null,
    carResolved: withCar ? (outcomes.correct + outcomes.asked) / withCar : null,
    wrongRate: withCar ? outcomes.wrong / withCar : null,
    p50: percentile(rows.filter((r) => !r.error).map((r) => r.ms ?? NaN), 0.5),
    p90: percentile(rows.filter((r) => !r.error).map((r) => r.ms ?? NaN), 0.9),
    confidence: avg(rows.map((r) => r.confidence)),
    rechecked: rows.filter((r) => r.detail?.secondary).length,
  };
}

export async function runResults(runId: number): Promise<ResultRow[]> {
  return q<ResultRow>(
    `SELECT r.sample_id, r.engine, r.text, r.confidence, r.ms, r.error, r.cer, r.wer, r.cars, r.maybe, r.outcome, r.detail,
            s.reference, s.expected_car, s.tags
       FROM eval_results r JOIN eval_samples s ON s.id = r.sample_id
      WHERE r.run_id = $1 ORDER BY r.sample_id, r.engine`,
    [runId],
  );
}

export function tagsOf(tags: string | null): string[] {
  return (tags ?? "")
    .split(/[،,؛;]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/** حد بالای بازه‌ی اطمینان ۹۵٪ (ویلسون) برای نسبت k از n: «۰ خطا در ۲۰۰ نمونه» یعنی خطا احتمالاً زیر ۱.۹٪ است، نه صفر */
export function wilsonUpper(k: number, n: number, z = 1.96): number | null {
  if (!n) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const r = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.min(1, (c + r) / d);
}
