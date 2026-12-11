// صدای فارسی روی سرور خودمان با Piper: بدون کلید API و بدون هزینه‌ی هر گفت‌وگو
//
// برنامه‌ی Piper و فایل صدا (fa_IR-ganji-medium) هنگام استقرار در پوشه‌ی web/piper گذاشته می‌شوند
// (scripts/fetch-piper.sh) و در خروجی standalone کپی می‌شوند؛ هنگام مکالمه چیزی دانلود نمی‌شود.
// یک پردازه‌ی Piper باز می‌ماند تا مدل برای هر جمله دوباره بارگذاری نشود؛ جمله‌ها به نوبت ساخته می‌شوند.

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, chmodSync, constants, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TtsProvider, TtsResult } from "./tts";

export const PIPER_DEFAULT_VOICE = "fa_IR-ganji-medium";
export const PIPER_LABEL = "Piper – فارسی (Ganji)";

/** پوشه‌ی Piper و صدای آن، یا null اگر روی این سرور نصب نیست */
export function piperInstall(): { dir: string; voice: string } | null {
  const voice = process.env.PIPER_VOICE?.trim() || PIPER_DEFAULT_VOICE;
  for (const dir of [process.env.PIPER_DIR?.trim(), path.join(process.cwd(), "piper")]) {
    if (dir && existsSync(path.join(dir, "piper")) && existsSync(path.join(dir, `${voice}.onnx`))) return { dir, voice };
  }
  return null;
}

const num = (name: string, min: number, max: number): string | null => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= min && v <= max && process.env[name]?.trim() ? String(v) : null;
};

type Job = { text: string; file: string; timeoutMs: number; resolve: (b: Buffer) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout };

class PiperProcess {
  private child: ChildProcessWithoutNullStreams | null = null;
  private queue: Job[] = [];
  private current: Job | null = null;
  private out = "";
  private errTail = "";
  private seq = 0;
  private idle?: NodeJS.Timeout;
  private readonly tmp = mkdtempSync(path.join(os.tmpdir(), "piper-"));

  constructor(
    private dir: string,
    private voice: string,
  ) {}

  synth(text: string, timeoutMs: number): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      this.queue.push({ text, file: path.join(this.tmp, `${++this.seq}.wav`), timeoutMs, resolve, reject });
      this.next();
    });
  }

  private start() {
    const bin = path.join(this.dir, "piper");
    try {
      accessSync(bin, constants.X_OK);
    } catch {
      chmodSync(bin, 0o755); // اگر کپی شدن اجازه‌ی اجرا را برداشته باشد
    }
    const args = ["--model", path.join(this.dir, `${this.voice}.onnx`), "--espeak_data", path.join(this.dir, "espeak-ng-data"), "--json-input"];
    const length = num("PIPER_LENGTH_SCALE", 0.5, 2); // کمتر از ۱ = تندتر
    if (length) args.push("--length_scale", length);
    const silence = num("PIPER_SENTENCE_SILENCE", 0, 2);
    if (silence) args.push("--sentence_silence", silence);
    const child = spawn(bin, args, {
      cwd: this.dir,
      // فقط چیزهایی که Piper لازم دارد؛ کلیدها و رمزهای برنامه به آن داده نمی‌شوند
      env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH ?? "/usr/bin:/bin", LD_LIBRARY_PATH: this.dir },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;
    this.out = "";
    this.errTail = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d: string) => this.onOutput(d));
    child.stderr.on("data", (d: string) => {
      this.errTail = (this.errTail + d).slice(-1200);
    });
    child.stdin.on("error", () => undefined); // اگر Piper بسته شده باشد، خطا در exit گزارش می‌شود
    child.on("error", (e) => this.ended(child, `Piper اجرا نشد: ${e.message}`));
    child.on("exit", (code, signal) => this.ended(child, `Piper بسته شد (${signal ?? `کد ${code}`})`));
  }

  private onOutput(data: string) {
    this.out += data;
    let i: number;
    while ((i = this.out.indexOf("\n")) >= 0) {
      const line = this.out.slice(0, i).trim();
      this.out = this.out.slice(i + 1);
      const job = this.current;
      if (!job || line !== job.file) continue;
      clearTimeout(job.timer);
      this.current = null;
      try {
        const wav = readFileSync(job.file);
        if (wav.length <= 44) throw new Error("Piper صدایی نساخت");
        job.resolve(wav);
      } catch (e) {
        job.reject(e instanceof Error ? e : new Error(String(e)));
      } finally {
        rmSync(job.file, { force: true });
      }
      this.next();
    }
  }

  private ended(child: ChildProcessWithoutNullStreams, why: string) {
    if (this.child !== child) return;
    this.child = null;
    const job = this.current;
    this.current = null;
    if (job) {
      clearTimeout(job.timer);
      rmSync(job.file, { force: true });
      const tail = this.errTail.trim().split("\n").slice(-3).join(" | ");
      job.reject(new Error(tail ? `${why}: ${tail}` : why));
    }
    this.next();
  }

  /** پردازه‌ی بیکار Piper به‌تنهایی برنامه را باز نگه نمی‌دارد؛ وقتی جمله‌ای در کار است نگه می‌دارد */
  private hold(on: boolean) {
    const c = this.child;
    if (!c) return;
    for (const h of [c, c.stdin, c.stdout, c.stderr] as unknown as { ref?: () => void; unref?: () => void }[]) {
      if (on) h.ref?.();
      else h.unref?.();
    }
  }

  private next(): void {
    if (this.current) return;
    const job = this.queue.shift();
    clearTimeout(this.idle);
    if (!job) {
      this.hold(false);
      // اگر مدتی جمله‌ای نیامد، Piper بسته می‌شود تا حافظه آزاد شود
      const minutes = Number(num("PIPER_IDLE_MINUTES", 1, 24 * 60) ?? 30);
      this.idle = setTimeout(() => {
        // پیش از بستن جدا می‌شود تا جمله‌ی تازه به پردازه‌ی در حال بسته شدن نرود
        const idle = this.child;
        this.child = null;
        idle?.stdin.end();
      }, minutes * 60_000);
      this.idle.unref();
      return;
    }
    if (!this.child) {
      try {
        this.start();
      } catch (e) {
        job.reject(new Error(`Piper اجرا نشد: ${e instanceof Error ? e.message : e}`));
        this.next();
        return;
      }
    }
    this.current = job;
    this.hold(true);
    job.timer = setTimeout(() => {
      if (this.current !== job) return;
      // گیر کرده: پردازه کنار گذاشته و بسته می‌شود و جمله‌ی بعدی با پردازه‌ی تازه ساخته می‌شود
      const stuck = this.child;
      this.child = null;
      this.current = null;
      stuck?.kill("SIGKILL");
      rmSync(job.file, { force: true });
      job.reject(new Error(`Piper در ${Math.round(job.timeoutMs / 1000)} ثانیه صدا نساخت`));
      this.next();
    }, job.timeoutMs);
    job.timer.unref();
    this.child!.stdin.write(`${JSON.stringify({ text: job.text, output_file: job.file })}\n`);
  }
}

const g = globalThis as { __piper?: Map<string, PiperProcess> };

function processFor(dir: string, voice: string): PiperProcess {
  const map = (g.__piper ??= new Map());
  const key = `${dir}|${voice}`;
  let p = map.get(key);
  if (!p) map.set(key, (p = new PiperProcess(dir, voice)));
  return p;
}

/** متن را برای Piper یک‌خطی و تمیز می‌کند (Piper هر خط ورودی را جدا می‌خواند) */
export function piperText(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
}

export class PiperTts implements TtsProvider {
  id = "piper";
  name = PIPER_LABEL;
  async synthesize(text: string): Promise<TtsResult> {
    const install = piperInstall();
    if (!install) throw new Error("Piper روی این سرور نصب نیست (پوشه‌ی piper همراه برنامه نیست؛ دوباره استقرار دهید)");
    const clean = piperText(text);
    if (!clean) throw new Error("متنی برای خواندن نیست");
    const timeoutMs = Number(num("PIPER_TIMEOUT_MS", 2000, 120_000) ?? 30_000);
    const audio = await processFor(install.dir, install.voice).synth(clean, timeoutMs);
    return { audio, mime: "audio/wav" };
  }
}
