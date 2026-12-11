// صدای TTS نمایشگاه → PCM خام برای موتور آواتار زنده
// Mynah صدا را این‌طور می‌خواهد: int16 little-endian، تک‌کاناله، ۲۴ کیلوهرتز، بدون سرآیند

import { spawn } from "node:child_process";
import { hasFfmpeg, parseWav } from "../eval/audio";

export const ENGINE_PCM_RATE = 24000;

/** تغییر نرخ نمونه‌برداری با درون‌یابی خطی (برای گفتار کافی است) */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || samples.length === 0) return samples;
  const length = Math.max(1, Math.round((samples.length * to) / from));
  const out = new Float32Array(length);
  const step = from / to;
  for (let i = 0; i < length; i++) {
    const pos = i * step;
    const a = Math.floor(pos);
    const b = Math.min(samples.length - 1, a + 1);
    const t = pos - a;
    out[i] = (samples[Math.min(a, samples.length - 1)] ?? 0) * (1 - t) + (samples[b] ?? 0) * t;
  }
  return out;
}

export function toS16le(samples: Float32Array): Buffer {
  const buf = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 32768 : s * 32767), i * 2);
  }
  return buf;
}

function mixDown(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = Math.min(...channels.map((c) => c.length));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (const c of channels) sum += c[i];
    out[i] = sum / channels.length;
  }
  return out;
}

const isMp3 = (b: Buffer) => b.subarray(0, 3).toString("ascii") === "ID3" || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0);

/** MP3 بدون ffmpeg (WebAssembly)؛ روی لیارا با پلتفرم next هم کار می‌کند */
async function decodeMp3(buf: Buffer): Promise<{ rate: number; samples: Float32Array } | null> {
  // بیرون از باندل: اگر لیارا next.config را بازنویسی کند، ساخت به خاطر Worker این بسته نمی‌شکند
  const { MPEGDecoder } = await import(/* turbopackIgnore: true */ "mpg123-decoder");
  const decoder = new MPEGDecoder();
  await decoder.ready;
  try {
    const r = decoder.decode(new Uint8Array(buf));
    if (!r.samplesDecoded || !r.channelData.length) return null;
    return { rate: r.sampleRate, samples: mixDown(r.channelData.map((c) => c.subarray(0, r.samplesDecoded))) };
  } finally {
    decoder.free();
  }
}

/** هر قالب دیگر (ogg، m4a…) فقط اگر ffmpeg نصب باشد (Dockerfile برنامه نصبش می‌کند) */
async function ffmpegPcm(buf: Buffer): Promise<Buffer | null> {
  if (!(await hasFfmpeg())) return null;
  return new Promise((resolve) => {
    const p = spawn(
      /*turbopackIgnore: true*/ process.env.FFMPEG_PATH || "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-ac", "1", "-ar", String(ENGINE_PCM_RATE), "pipe:1"],
      { stdio: ["pipe", "pipe", "ignore"] },
    );
    const parts: Buffer[] = [];
    const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
    p.stdout.on("data", (d: Buffer) => parts.push(d));
    p.on("error", () => resolve(null));
    p.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0 && parts.length ? Buffer.concat(parts) : null);
    });
    p.stdin.on("error", () => {});
    p.stdin.end(buf);
  });
}

/** فایل صوتی TTS (WAV، MP3 یا با ffmpeg هر قالب) → PCM خام ۲۴ کیلوهرتز؛ null اگر قالب پشتیبانی نشد */
export async function toEnginePcm(audio: Buffer): Promise<Buffer | null> {
  const wav = parseWav(audio);
  if (wav) return toS16le(resample(wav.samples, wav.rate, ENGINE_PCM_RATE));
  if (isMp3(audio)) {
    const mp3 = await decodeMp3(audio).catch((e) => {
      console.error("mp3 decode failed", e);
      return null;
    });
    if (mp3) return toS16le(resample(mp3.samples, mp3.rate, ENGINE_PCM_RATE));
  }
  return ffmpegPcm(audio);
}

/**
 * حافظه‌ی کوتاه صدای جمله‌های تکراری (خوش‌آمد، «متوجه نشدم»…) تا چهره بی‌درنگ شروع به گفتن کند.
 * فقط متن‌های کوتاه؛ قدیمی‌ترین مورد اول بیرون می‌رود.
 */
export class PcmCache {
  private items = new Map<string, { at: number; pcm: Buffer }>();
  constructor(
    private maxItems = 32,
    private ttlMs = 30 * 60_000,
    private maxTextChars = 220,
  ) {}

  key(providerId: string, text: string): string | null {
    return text.length <= this.maxTextChars ? `${providerId}\u0000${text}` : null;
  }

  get(key: string | null, now = Date.now()): Buffer | null {
    if (!key) return null;
    const hit = this.items.get(key);
    if (!hit) return null;
    this.items.delete(key);
    if (now - hit.at > this.ttlMs) return null;
    this.items.set(key, hit);
    return hit.pcm;
  }

  put(key: string | null, pcm: Buffer, now = Date.now()) {
    if (!key || pcm.length > 3_000_000) return;
    this.items.delete(key);
    this.items.set(key, { at: now, pcm });
    while (this.items.size > this.maxItems) this.items.delete(this.items.keys().next().value as string);
  }

  get size() {
    return this.items.size;
  }
}
