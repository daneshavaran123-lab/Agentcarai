import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeWav, parseWav, phoneSimulate, wavDurationMs } from "./audio";

function tone(rate: number, ms: number, hz = 440) {
  const n = Math.round((rate * ms) / 1000);
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / rate);
  return { rate, samples: s };
}

test("WAV رفت و برگشت", () => {
  const wav = encodeWav(tone(16000, 500));
  const p = parseWav(wav)!;
  assert.equal(p.rate, 16000);
  assert.equal(p.samples.length, 8000);
  assert.ok(Math.abs(p.samples[100] - 0.5 * Math.sin((2 * Math.PI * 440 * 100) / 16000)) < 1e-3);
  assert.equal(wavDurationMs(wav), 500);
  assert.equal(parseWav(Buffer.from("not a wav file at all, definitely not")), null);
});

test("شبیه‌سازی تلفن: ۸ کیلوهرتز، همان مدت، با نویز تکرارپذیر", () => {
  const wav = encodeWav(tone(16000, 1000));
  const a = phoneSimulate(wav, { phone: true, snr: 10, seed: 7 })!;
  const b = phoneSimulate(wav, { phone: true, snr: 10, seed: 7 })!;
  const p = parseWav(a)!;
  assert.equal(p.rate, 8000);
  assert.ok(Math.abs(p.samples.length - 8000) <= 1);
  assert.ok(a.equals(b));
  // سیگنال هنوز غالب است
  let sig = 0;
  for (const x of p.samples) sig += x * x;
  assert.ok(sig / p.samples.length > 0.05);
  assert.equal(phoneSimulate(Buffer.from("x"), { phone: true }), null);
});
