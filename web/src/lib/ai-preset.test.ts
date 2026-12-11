import { test } from "node:test";
import assert from "node:assert/strict";
import { authHeaders, env, envCfg, presetInfo } from "./providers/http";
import { audioFormat, cleanTranscript } from "./providers/stt";

const KEYS = [
  "DITFA_API_KEY", "DITFA_STT_MODEL", "DITFA_TTS_MODEL", "LLM_MODEL", "STT_PROVIDER", "LLM_PROVIDER",
  "LIARA_AI_URL", "LIARA_AI_KEY", "LIARA_AI_MODEL", "LIARA_STT_MODEL", "LIARA_AI_REASONING", "LIARA_STT_REASONING",
];
function withEnv(vars: Record<string, string>, fn: () => void) {
  const old = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, vars);
  try {
    fn();
  } finally {
    for (const k of KEYS) {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    }
  }
}

test("با فقط کلید دیتفا: مدل زبانی و ویسپر خودشان تنظیم می‌شوند، بدون صدا", () => {
  withEnv({ DITFA_API_KEY: "k-test" }, () => {
    assert.equal(env("LLM_PROVIDER"), "openai");
    assert.equal(envCfg("LLM_")("BASE_URL"), "https://gateway.ditfa.com/v1");
    assert.equal(envCfg("LLM_")("MODEL"), "ditfa/fa-live-v1");
    assert.equal(env("STT_PROVIDER", "none"), "openai");
    assert.equal(envCfg("STT_")("MODEL"), "whisper-1");
    assert.deepEqual(authHeaders(envCfg("STT_")), { Authorization: "Bearer k-test" });
    assert.equal(env("TTS_PROVIDER", "none"), "none");
  });
});

test("متغیر صریح بر سرویس آماده مقدم است؛ بدون کلید هیچ اثری ندارد", () => {
  withEnv({ DITFA_API_KEY: "k-test", LLM_MODEL: "other", DITFA_STT_MODEL: "off" }, () => {
    assert.equal(envCfg("LLM_")("MODEL"), "other");
    assert.equal(env("STT_PROVIDER", "none"), "none");
  });
  withEnv({}, () => {
    assert.equal(env("LLM_PROVIDER", "mock"), "mock");
    assert.equal(envCfg("STT_")("MODEL", "x"), "x");
  });
});

test("هوش مصنوعی لیارا با نشانی و کلید: مدل زبانی و شنیدن صدا با همان مدل", () => {
  withEnv({ LIARA_AI_URL: "https://ai.liara.ir/api/abc123/v1/", LIARA_AI_KEY: "lk" }, () => {
    assert.equal(env("LLM_PROVIDER"), "openai");
    assert.equal(envCfg("LLM_")("BASE_URL"), "https://ai.liara.ir/api/abc123/v1");
    assert.equal(envCfg("LLM_")("MODEL"), "google/gemini-3-flash-preview");
    assert.equal(envCfg("LLM_")("MAX_TOKENS"), "4000");
    assert.equal(envCfg("LLM_")("REASONING_EFFORT"), "low");
    assert.equal(envCfg("STT_")("REASONING_EFFORT"), "minimal");
    assert.equal(env("STT_PROVIDER", "none"), "chat");
    assert.equal(envCfg("STT_")("MODEL"), "google/gemini-3-flash-preview");
    assert.deepEqual(authHeaders(envCfg("STT_")), { Authorization: "Bearer lk" });
    assert.equal(env("TTS_PROVIDER", "none"), "none");
    assert.deepEqual(presetInfo(), { liara: "ok", ditfa: false });
  });
  withEnv({ LIARA_AI_URL: "https://ai.liara.ir/api/x/v1/chat/completions", LIARA_AI_KEY: "lk", LIARA_AI_MODEL: "google/gemini-3.1-flash-lite", LIARA_AI_REASONING: "low" }, () => {
    assert.equal(envCfg("LLM_")("BASE_URL"), "https://ai.liara.ir/api/x/v1");
    assert.equal(envCfg("STT_")("MODEL"), "google/gemini-3.1-flash-lite");
    assert.equal(envCfg("STT_")("REASONING_EFFORT"), "minimal");
  });
  withEnv({ LIARA_AI_URL: "https://ai.liara.ir/api/x/v1", LIARA_AI_KEY: "lk", LIARA_AI_REASONING: "off" }, () => {
    assert.equal(envCfg("LLM_")("REASONING_EFFORT"), "");
    assert.equal(envCfg("STT_")("REASONING_EFFORT"), "");
  });
});

test("عنوان حدسی حذف می‌شود؛ reasoning ردشده دیگر فرستاده نمی‌شود", async () => {
  const { dropGuessedTitle } = await import("./agent/run");
  assert.equal(dropGuessedTitle("خانم طباطبایی عزیز، پس ثبت کنم؟"), "طباطبایی عزیز، پس ثبت کنم؟");
  assert.equal(dropGuessedTitle("ممنون آقای رضایی."), "ممنون رضایی.");
  assert.equal(dropGuessedTitle("خانه‌ی شما"), "خانه‌ی شما");
  const { reasoningFor, rejectedReasoning } = await import("./providers/http");
  assert.equal(reasoningFor("b", "m", "low"), "low");
  assert.equal(rejectedReasoning("b", "m", 400), true);
  assert.equal(reasoningFor("b", "m", "low"), "");
  assert.equal(rejectedReasoning("b", "m2", 500), false);
});

test("لیارا بدون نشانی کار نمی‌کند؛ با دیتفا: هر بخش از یک سرویس", () => {
  withEnv({ LIARA_AI_KEY: "lk" }, () => {
    assert.equal(env("LLM_PROVIDER", "mock"), "mock");
    assert.equal(presetInfo().liara, "no_url");
  });
  withEnv({ LIARA_AI_URL: "https://ai.liara.ir/api/x/v1", LIARA_AI_KEY: "lk", DITFA_API_KEY: "dk" }, () => {
    assert.equal(envCfg("LLM_")("API_KEY"), "lk");
    assert.equal(envCfg("STT_")("API_KEY"), "lk");
  });
  withEnv({ LIARA_AI_URL: "https://ai.liara.ir/api/x/v1", LIARA_AI_KEY: "lk", LIARA_STT_MODEL: "off", DITFA_API_KEY: "dk" }, () => {
    assert.equal(envCfg("LLM_")("API_KEY"), "lk");
    assert.equal(env("STT_PROVIDER"), "openai");
    assert.equal(envCfg("STT_")("MODEL"), "whisper-1");
    assert.equal(envCfg("STT_")("API_KEY"), "dk");
    assert.equal(envCfg("STT_")("BASE_URL"), "https://gateway.ditfa.com/v1");
  });
});

test("پاک کردن متن شنیده‌شده و قالب صدا", () => {
  assert.equal(cleanTranscript("«سلام، تارا دارین؟»"), "سلام، تارا دارین؟");
  assert.equal(cleanTranscript("Transcript: سلام"), "سلام");
  assert.equal(cleanTranscript("```\nسلام\n```"), "سلام");
  assert.equal(cleanTranscript("[silence]"), "");
  assert.equal(cleanTranscript("(سکوت)"), "");
  assert.equal(cleanTranscript("..."), "");
  assert.equal(audioFormat("audio/wav"), "wav");
  assert.equal(audioFormat("audio/mpeg"), "mp3");
  assert.equal(audioFormat("audio/mp4"), "m4a");
  assert.equal(audioFormat("audio/webm;codecs=opus"), "webm");
  assert.equal(audioFormat("", "a.ogg"), "ogg");
});

test("پیام‌ها برای Gemini: شروع با کاربر و یکی شدن نقش‌های پشت‌سرهم", async () => {
  const { normalizeMessages } = await import("./providers/llm");
  const out = normalizeMessages([
    { role: "system", content: "s" },
    { role: "assistant", content: "سلام" },
    { role: "user", content: "a" },
    { role: "user", content: "b" },
    { role: "assistant", content: "c" },
  ]);
  assert.deepEqual(
    out.map((m) => [m.role, m.content]),
    [["system", "s"], ["user", "(تماس وصل شد)"], ["assistant", "سلام"], ["user", "a\n\nb"], ["assistant", "c"]],
  );
  const native = normalizeMessages([
    { role: "system", content: "s" },
    { role: "user", content: "u" },
    { role: "assistant", content: "", tool_calls: [{ id: "1", name: "t", arguments: "{}" }] },
    { role: "tool", content: "{}", tool_call_id: "1", name: "t" },
    { role: "assistant", content: "x" },
  ]);
  assert.equal(native.length, 5);
});
