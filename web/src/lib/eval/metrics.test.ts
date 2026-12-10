import { test } from "node:test";
import assert from "node:assert/strict";
import { cer, checkCar, normText, percentile, wer } from "./metrics";
import type { CarUnderstanding } from "../cars/vocab";

const u = (matches: CarUnderstanding["matches"], fuzzy?: CarUnderstanding["fuzzy"]): CarUnderstanding => ({
  text: "",
  changed: false,
  matches,
  hints: [],
  ...(fuzzy ? { fuzzy } : {}),
});
const m = (names: string[], alternatives?: string[]) => ({ heard: "", text: "", names, source: "catalog" as const, inStock: false, changed: false, ...(alternatives ? { alternatives } : {}) });

test("WER و CER با ارقام و نیم‌فاصله‌ی یکدست", () => {
  assert.equal(normText("سلام، پژو ۲۰۶ می‌خوام!"), "سلام پژو 206 میخوام");
  assert.equal(normText("نمی خوام"), "نمیخوام");
  assert.equal(wer("یه پژو ۲۰۶ می‌خوام", "یه پژو 206 میخوام"), 0);
  assert.equal(wer("یه پژو ۲۰۶ می‌خوام", "یه پژو 207 میخوام"), 1 / 4);
  assert.equal(cer("یه پژو ۲۰۶ می‌خوام", "یه پژو 206 میخوام"), 0);
  assert.equal(wer("", "x"), null);
});

test("نتیجه‌ی نام خودرو", () => {
  assert.equal(checkCar("سیتروئن C3", u([m(["سیتروئن C3"])])).outcome, "correct");
  assert.equal(checkCar("سیتروئن C3", u([m(["پژو ۲۰۶"])])).outcome, "wrong");
  assert.equal(checkCar("جک S5", u([m(["هایما S5", "جک S5"], ["هایما S5", "جک S5"])])).outcome, "asked");
  assert.equal(checkCar("تیبا", u([], [{ heard: "طیبا", near: ["تیبا"] }])).outcome, "asked");
  assert.equal(checkCar("تارا", u([m(["پژو ۲۰۶"])], [{ heard: "x", near: ["رانا"] }])).outcome, "asked_wrong");
  assert.equal(checkCar("تارا", u([])).outcome, "missed");
  assert.equal(checkCar("پژو ۲۰۶", u([m(["پژو ۲۰۷"])]), ["پژو ۲۰۶", "پژو ۲۰۷"]).outcome, "asked");
});

test("صدک", () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(percentile([], 0.5), null);
  assert.equal(percentile([10, 20], 0.9), 19);
});
