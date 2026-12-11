import { test } from "node:test";
import assert from "node:assert/strict";
import { authHeaders, env, envCfg } from "./providers/http";

const KEYS = ["DITFA_API_KEY", "DITFA_STT_MODEL", "DITFA_TTS_MODEL", "LLM_MODEL", "STT_PROVIDER", "LLM_PROVIDER"];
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
