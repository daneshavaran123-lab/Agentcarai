import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeWav } from "../eval/audio";
import { decodeSession, encodeSession, iceServers, ttsKeyMatches, unwrapEngine } from "./engine";
import { ENGINE_PCM_RATE, PcmCache, resample, toEnginePcm, toS16le } from "./pcm";

test("تغییر نرخ نمونه‌برداری و تبدیل به int16", () => {
  const s = new Float32Array([0, 0.5, 1, 0.5]);
  assert.equal(resample(s, 16000, 16000), s);
  const up = resample(s, 16000, 24000);
  assert.equal(up.length, 6);
  assert.equal(up[0], 0);
  assert.ok(Math.abs(up[1] - 1 / 3) < 1e-6); // جایگاه 0.667 بین 0 و 0.5
  assert.equal(up[3], 1);
  assert.equal(resample(new Float32Array(48000), 48000, 24000).length, 24000);
  const pcm = toS16le(new Float32Array([0, 1, -1, 2, -2]));
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => pcm.readInt16LE(i * 2)), [0, 32767, -32768, 32767, -32768]);
});

test("صدای WAV سرویس TTS → PCM خام ۲۴ کیلوهرتز برای موتور", async () => {
  const samples = new Float32Array(16000).map((_, i) => 0.3 * Math.sin((2 * Math.PI * 440 * i) / 16000));
  const pcm = await toEnginePcm(encodeWav({ rate: 16000, samples }));
  assert.ok(pcm);
  // یک ثانیه در ۲۴ کیلوهرتز، ۲ بایت برای هر نمونه، بدون سرآیند WAV
  assert.equal(pcm.length, ENGINE_PCM_RATE * 2);
  assert.notEqual(pcm.subarray(0, 4).toString("ascii"), "RIFF");
  const peak = Math.max(...Array.from({ length: 2000 }, (_, i) => Math.abs(pcm.readInt16LE(i * 2))));
  assert.ok(peak > 9000 && peak < 10500, `peak ${peak}`);
});

test("پاسخ‌های موتور: Mynah خطا را با HTTP 200 و code غیر صفر می‌دهد", () => {
  assert.equal(unwrapEngine({ code: 0, data: true }), true);
  assert.equal(unwrapEngine({ code: 0, data: null }), null);
  assert.throws(() => unwrapEngine({ code: -1, msg: "session not found" }), /session not found/);
  const raw = { sdp: "v=0", type: "answer", sessionid: "abc" };
  assert.equal(unwrapEngine(raw), raw);
});

test("شناسه‌ی جلسه با همان نوع برمی‌گردد (Mynah رشته، LiveTalking عدد)", () => {
  assert.equal(decodeSession(encodeSession("a1b2")), "a1b2");
  assert.equal(decodeSession(encodeSession(42)), 42);
  assert.equal(decodeSession("12"), 12);
  assert.equal(decodeSession(null), null);
  assert.equal(decodeSession("{bad"), null);
  assert.equal(decodeSession('{"x":1}'), null);
});

test("سرورهای STUN/TURN مرورگر و رمز نشانی صدا", () => {
  const before = { ice: process.env.AVATAR_ICE_SERVERS, key: process.env.AVATAR_ENGINE_TTS_KEY };
  try {
    process.env.AVATAR_ICE_SERVERS = JSON.stringify([
      { urls: "turn:turn.example.ir:3478", username: "u", credential: "p" },
      { urls: ["stun:stun.example.ir:3478"] },
      { urls: "http://bad" },
      "nope",
    ]);
    assert.deepEqual(
      iceServers().map((s) => s.urls),
      ["turn:turn.example.ir:3478", ["stun:stun.example.ir:3478"]],
    );
    process.env.AVATAR_ICE_SERVERS = "not json";
    assert.deepEqual(iceServers(), []);

    process.env.AVATAR_ENGINE_TTS_KEY = "short";
    assert.equal(ttsKeyMatches("short"), false); // کمتر از ۲۴ نویسه = خاموش
    const key = "k3y_0123456789abcdefghijKLMN";
    process.env.AVATAR_ENGINE_TTS_KEY = key;
    assert.equal(ttsKeyMatches(key), true);
    assert.equal(ttsKeyMatches(key.slice(0, -1) + "X"), false);
    assert.equal(ttsKeyMatches(""), false);
  } finally {
    process.env.AVATAR_ICE_SERVERS = before.ice;
    process.env.AVATAR_ENGINE_TTS_KEY = before.key;
    if (before.ice === undefined) delete process.env.AVATAR_ICE_SERVERS;
    if (before.key === undefined) delete process.env.AVATAR_ENGINE_TTS_KEY;
  }
});

test("حافظه‌ی صدای جمله‌های تکراری: کوتاه، با تاریخ انقضا و سقف تعداد", () => {
  const c = new PcmCache(2, 1000, 10);
  const a = Buffer.from([1, 2]);
  assert.equal(c.key("tts", "این جمله بیش از ده نویسه است"), null);
  const k1 = c.key("tts", "سلام");
  assert.notEqual(k1, c.key("other", "سلام"), "موتور صدا بخشی از کلید است");
  c.put(k1, a, 0);
  assert.equal(c.get(k1, 500), a);
  assert.equal(c.get(k1, 1501), null, "منقضی");
  c.put(c.key("tts", "۱"), a, 0);
  c.put(c.key("tts", "۲"), a, 0);
  c.get(c.key("tts", "۱"), 10); // تازه شد
  c.put(c.key("tts", "۳"), a, 20);
  assert.equal(c.size, 2);
  assert.equal(c.get(c.key("tts", "۲"), 30), null, "قدیمی‌ترین بیرون رفت");
  assert.equal(c.get(c.key("tts", "۱"), 30), a);
  c.put(null, a);
  assert.equal(c.size, 2);
});
