// کار با فایل صوتی نمونه‌های آزمون: خواندن WAV، تبدیل قالب با ffmpeg (اگر نصب باشد)
// و شبیه‌سازی خط تلفن (۸ کیلوهرتز، فشرده‌سازی μ-law، باند ۳۰۰ تا ۳۴۰۰ هرتز و نویز)

import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Pcm = { rate: number; samples: Float32Array };

/** WAV با PCM 16 بیتی یا float 32 بیتی؛ چندکاناله به تک‌کاناله تبدیل می‌شود */
export function parseWav(buf: Buffer): Pcm | null {
  if (buf.length < 44 || buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WAVE") return null;
  let pos = 12;
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  while (pos + 8 <= buf.length) {
    const id = buf.toString("ascii", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const body = pos + 8;
    if (id === "fmt ") {
      let format = buf.readUInt16LE(body);
      if (format === 0xfffe && size >= 26) format = buf.readUInt16LE(body + 24); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === "data" && fmt) {
      const end = Math.min(buf.length, body + size);
      const { format, channels, rate, bits } = fmt;
      const bytes = bits / 8;
      if (!channels || !rate || !((format === 1 && bits === 16) || (format === 3 && bits === 32))) return null;
      const frames = Math.floor((end - body) / (bytes * channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) {
          const at = body + (i * channels + c) * bytes;
          sum += format === 1 ? buf.readInt16LE(at) / 32768 : buf.readFloatLE(at);
        }
        out[i] = sum / channels;
      }
      return { rate, samples: out };
    }
    pos = body + size + (size % 2);
  }
  return null;
}

export function encodeWav(pcm: Pcm): Buffer {
  const n = pcm.samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write("WAVE", 8, "ascii");
  buf.write("fmt ", 12, "ascii");
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(pcm.rate, 24);
  buf.writeUInt32LE(pcm.rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36, "ascii");
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.samples[i] * 32767))), 44 + i * 2);
  return buf;
}

export function wavDurationMs(buf: Buffer): number | null {
  const p = parseWav(buf);
  return p ? Math.round((p.samples.length / p.rate) * 1000) : null;
}

/** کاهش نرخ نمونه با فیلتر میانگین (کافی برای شبیه‌سازی) */
function resample(pcm: Pcm, rate: number): Pcm {
  if (pcm.rate === rate) return pcm;
  const ratio = pcm.rate / rate;
  const n = Math.floor(pcm.samples.length / ratio);
  const out = new Float32Array(n);
  const half = Math.max(0.5, ratio / 2);
  for (let i = 0; i < n; i++) {
    const center = i * ratio;
    const a = Math.max(0, Math.floor(center - half));
    const b = Math.min(pcm.samples.length - 1, Math.ceil(center + half));
    let sum = 0;
    for (let j = a; j <= b; j++) sum += pcm.samples[j];
    out[i] = sum / (b - a + 1);
  }
  return { rate, samples: out };
}

// G.711 μ-law
function muEncode(x: number): number {
  const BIAS = 0x84;
  let s = Math.max(-32635, Math.min(32635, Math.round(x * 32767)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  s += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; mask >>= 1) exp--;
  const mant = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}
function muDecode(u: number): number {
  const v = ~u & 0xff;
  const sign = v & 0x80;
  const exp = (v >> 4) & 0x07;
  const mant = v & 0x0f;
  const s = (((mant << 3) + 0x84) << exp) - 0x84;
  return (sign ? -s : s) / 32768;
}

/** عدد شبه‌تصادفی تکرارپذیر (برای اینکه آزمون‌ها قابل مقایسه باشند) */
function rng(seed: number) {
  let t = seed >>> 0 || 1;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * شبیه‌سازی تماس تلفنی: ۸ کیلوهرتز، باند تلفن، μ-law و نویز با نسبت سیگنال به نویز snr (دسی‌بل).
 * خروجی WAV ۸ کیلوهرتز؛ اگر ورودی WAV قابل خواندن نبود null.
 */
export function phoneSimulate(wav: Buffer, opts: { phone?: boolean; snr?: number | null; seed?: number }): Buffer | null {
  const src = parseWav(wav);
  if (!src) return null;
  let pcm: Pcm = { rate: src.rate, samples: Float32Array.from(src.samples) };
  if (opts.phone) {
    pcm = resample(pcm, 8000);
    // بالاگذر ساده حدود ۳۰۰ هرتز
    const rc = 1 / (2 * Math.PI * 300);
    const dt = 1 / pcm.rate;
    const alpha = rc / (rc + dt);
    let prevIn = 0;
    let prevOut = 0;
    for (let i = 0; i < pcm.samples.length; i++) {
      const x = pcm.samples[i];
      prevOut = alpha * (prevOut + x - prevIn);
      prevIn = x;
      pcm.samples[i] = prevOut;
    }
  }
  if (opts.snr != null && Number.isFinite(opts.snr)) {
    let power = 0;
    for (const x of pcm.samples) power += x * x;
    power /= Math.max(1, pcm.samples.length);
    const noiseRms = Math.sqrt(power / Math.pow(10, opts.snr / 10));
    const r = rng(opts.seed ?? 1);
    for (let i = 0; i < pcm.samples.length; i++) {
      // نویز گوسی تقریبی
      const g = (r() + r() + r() + r() + r() + r() - 3) / Math.sqrt(0.5);
      pcm.samples[i] += g * noiseRms;
    }
  }
  if (opts.phone) for (let i = 0; i < pcm.samples.length; i++) pcm.samples[i] = muDecode(muEncode(pcm.samples[i]));
  return encodeWav(pcm);
}

// ---------- ffmpeg ----------

let ffmpegOk: Promise<boolean> | null = null;

export function hasFfmpeg(): Promise<boolean> {
  ffmpegOk ??= new Promise((resolve) => {
    try {
      const p = spawn(process.env.FFMPEG_PATH || "ffmpeg", ["-version"], { stdio: "ignore" });
      p.on("error", () => resolve(false));
      p.on("exit", (code) => resolve(code === 0));
    } catch {
      resolve(false);
    }
  });
  return ffmpegOk;
}

/** هر قالب صوتی (mp3، m4a، ogg، ...) → WAV تک‌کاناله‌ی ۱۶ کیلوهرتز. اگر ffmpeg نبود یا نشد، null */
export async function toWav16k(data: Buffer, filename = "audio"): Promise<Buffer | null> {
  if (!(await hasFfmpeg())) return null;
  const dir = await mkdtemp(join(tmpdir(), "carshop-audio-"));
  const ext = (filename.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? "bin").toLowerCase();
  const input = join(dir, `in.${ext}`);
  const output = join(dir, "out.wav");
  try {
    await writeFile(input, data);
    const ok = await new Promise<boolean>((resolve) => {
      const p = spawn(process.env.FFMPEG_PATH || "ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-i", input, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", output], {
        stdio: "ignore",
      });
      const timer = setTimeout(() => p.kill("SIGKILL"), 60_000);
      p.on("error", () => resolve(false));
      p.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    });
    return ok ? await readFile(output) : null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** برای ذخیره‌ی نمونه: WAV می‌ماند، بقیه اگر ممکن بود به WAV تبدیل می‌شود */
export async function normalizeUpload(data: Buffer, mime: string, filename: string): Promise<{ data: Buffer; mime: string; durationMs: number | null }> {
  if (parseWav(data)) return { data, mime: "audio/wav", durationMs: wavDurationMs(data) };
  const wav = await toWav16k(data, filename);
  if (wav) return { data: wav, mime: "audio/wav", durationMs: wavDurationMs(wav) };
  return { data, mime: mime || "application/octet-stream", durationMs: null };
}
