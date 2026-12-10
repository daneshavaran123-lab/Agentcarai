import { test } from "node:test";
import assert from "node:assert/strict";
import { readingScript, spokenVariants } from "./script";

test("شکل‌های گفتاری نام خودرو", () => {
  const c3 = spokenVariants("سیتروئن C3", "سیتروئن");
  assert.ok(c3.includes("سیتروئن سی سه"), c3.join(" | "));
  assert.ok(c3.includes("سی تری"), c3.join(" | "));
  const x55 = spokenVariants("ام‌وی‌ام X55", "ام‌وی‌ام");
  assert.ok(x55.includes("ایکس پنجاه و پنج"), x55.join(" | "));
  assert.ok(spokenVariants("پژو ۲۰۷", "پژو").includes("دویست و هفت"));
  assert.ok(spokenVariants("تیگو ۷").includes("تیگو سون"));
});

test("جمله‌های ضبط تکرارپذیر و با نام خودرو", () => {
  const cars = [{ name: "سیتروئن C3", brand: "سیتروئن" }, { name: "پژو ۲۰۷", brand: "پژو" }];
  const a = readingScript(cars, 12, 42);
  assert.deepEqual(a, readingScript(cars, 12, 42));
  assert.equal(a.length, 12);
  assert.ok(a.filter((l) => l.car).length >= 8);
  assert.ok(a.every((l) => !l.text.includes("{")));
});
