import { test } from "node:test";
import assert from "node:assert/strict";
import { DB_HELP, classifyDbError } from "./db-error";

const err = (code: string | undefined, message = "x") => Object.assign(new Error(message), code ? { code } : {});

test("خطاهای رایج اتصال پایگاه داده درست دسته‌بندی می‌شوند", () => {
  assert.equal(classifyDbError(err("28P01")).state, "auth_failed");
  assert.equal(classifyDbError(err(undefined, "SASL: SCRAM-SERVER-FIRST-MESSAGE: client password must be a string")).state, "auth_failed");
  assert.equal(classifyDbError(err("3D000")).state, "no_database");
  for (const c of ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT"]) assert.equal(classifyDbError(err(c)).state, "unreachable", c);
  assert.equal(classifyDbError(err(undefined, "Connection terminated due to connection timeout")).state, "unreachable");
  assert.equal(classifyDbError(err(undefined, "The server does not support SSL connections")).state, "ssl");
  assert.equal(classifyDbError(err("SELF_SIGNED_CERT_IN_CHAIN")).state, "ssl");
  assert.equal(classifyDbError(err("ERR_INVALID_URL", "Invalid URL")).state, "bad_url");
  assert.deepEqual(classifyDbError(err("42P01")), { state: "error", code: "42P01" });
  assert.deepEqual(classifyDbError(null), { state: "error", code: "UNKNOWN" });
});

test("نتیجه هیچ‌وقت متن خطا (که ممکن است نشانی یا رمز داشته باشد) را برنمی‌گرداند", () => {
  const r = classifyDbError(err(undefined, "password authentication failed for user secretuser at secret-host"));
  assert.ok(!JSON.stringify(r).includes("secret"));
});

test("هر حالت راهنمای فارسی دارد", () => {
  for (const [state, h] of Object.entries(DB_HELP)) {
    assert.ok(h.title, state);
    if (state !== "ok") assert.ok(h.fix.length > 20, state);
  }
});
