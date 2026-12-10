import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SCENARIOS, parseScenarios } from "./sales-test";

test("سناریوهای پیش‌فرض خوانده می‌شوند", () => {
  const s = parseScenarios(DEFAULT_SCENARIOS);
  assert.equal(s.length, 10);
  assert.ok(s.every((x) => x.messages.length > 0 && x.expect.length > 0));
  assert.deepEqual(s[2].expect, ["پیشنهاد", "مقایسه", "قدم بعدی"]);
});

test("قالب ساده و انتظارهای ناشناخته", () => {
  const s = parseScenarios("## تست\nمشتری: سلام\n> قیمت تارا؟\nانتظار: پیشنهاد، چیز ناشناخته، ارجاع\n\nمشتری: بدون عنوان");
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].messages, ["سلام", "قیمت تارا؟", "بدون عنوان"]);
  assert.deepEqual(s[0].expect, ["پیشنهاد", "ارجاع"]);
});
