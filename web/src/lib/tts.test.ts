import { test } from "node:test";
import assert from "node:assert/strict";
import { audioFromResponse, openAiSpeechBody, pcmToWav, supportedFormat } from "./providers/tts";
import type { Cfg } from "./providers/http";

const mp3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 1)]);
const pcm = Buffer.alloc(480, 2);

test("پاسخ صدا: فایل، JSON با base64، و PCM خام", () => {
  assert.deepEqual(audioFromResponse(mp3, "audio/mpeg"), { audio: mp3, mime: "audio/mpeg" });
  const j = Buffer.from(JSON.stringify({ audio: mp3.toString("base64") }));
  assert.equal(audioFromResponse(j, "application/json").mime, "audio/mpeg");
  const j2 = Buffer.from(JSON.stringify({ data: { audio: pcm.toString("base64") }, format: "pcm" }));
  const r2 = audioFromResponse(j2, "application/json");
  assert.equal(r2.mime, "audio/wav");
  assert.equal(r2.audio.length, 44 + pcm.length);
  const r3 = audioFromResponse(pcm, "audio/L16;rate=16000");
  assert.equal(r3.mime, "audio/wav");
  assert.equal(r3.audio.readUInt32LE(24), 16000);
  assert.throws(() => audioFromResponse(Buffer.from('{"error":"x"}'), "application/json"), /فایل صوتی نداشت/);
  assert.equal(pcmToWav(pcm).subarray(0, 4).toString(), "RIFF");
});

test("بدنه‌ی /audio/speech: صدای «-» فرستاده نمی‌شود", () => {
  const cfg = (o: Record<string, string>): Cfg => (n, f = "") => o[n] ?? f;
  assert.deepEqual(openAiSpeechBody(cfg({ MODEL: "m", VOICE: "-" }), "سلام"), { model: "m", input: "سلام", response_format: "mp3" });
  assert.equal(openAiSpeechBody(cfg({}), "x").voice, "alloy");
  assert.equal(openAiSpeechBody(cfg({ VOICE: "Kore" }), "x").voice, "Kore");
});

test("قالب صدا: اگر mp3 را نپذیرفت، قالبی که خودش گفته فرستاده می‌شود", async () => {
  const err = `{"error":{"message":"response_format \\"mp3\\" is not supported by this provider. Supported: pcm, wav.","code":400}}`;
  assert.equal(supportedFormat(err, "mp3"), "wav");
  assert.equal(supportedFormat(err, "wav"), "pcm");
  assert.equal(supportedFormat(`{"error":"Your current plan does not support this model."}`, "mp3"), null);
  assert.equal(openAiSpeechBody((n, f = "") => (n === "MODEL" ? "m" : f), "x", "wav").response_format, "wav");
  // PCM خام که با 0xff شروع می‌شود mp3 حساب نمی‌شود
  const pcm = Buffer.from([0xff, 0xff, 0xfe, 0xff, 0, 0, 1, 0]);
  const r = audioFromResponse(pcm, "application/octet-stream", "pcm");
  assert.equal(r.mime, "audio/wav");
  assert.equal(r.audio.length, 44 + pcm.length);
  const { explainVoiceError } = await import("./voice-candidates");
  assert.match(explainVoiceError(`TTS HTTP 400: {"message":"Your current plan does not support this model. Please upgrade your plan."}`), /^پلن فعلی/);
  assert.equal(explainVoiceError("x"), "x");
});
