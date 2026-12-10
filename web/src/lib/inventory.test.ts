import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatus, parseYear } from "./inventory";

test("وضعیت‌های پنل نمایشگاه: فقط «موجود…» به مشتری پیشنهاد می‌شود", () => {
  const s = (t: string) => parseStatus(t).status;
  assert.equal(s(""), "available");
  assert.equal(s("موجود"), "available");
  assert.equal(s("موجود پارکینگ 1"), "available");
  assert.equal(s("موجود نمایشگاه"), "available");
  assert.equal(s("ناموجود"), "hidden");
  assert.equal(s("رزرو"), "reserved");
  assert.equal(s("فروش"), "sold");
  assert.equal(s("فروخته‌شده"), "sold");
  assert.equal(s("خروج مالک"), "hidden");
  assert.equal(s("خروج موقت"), "hidden");
  assert.equal(s("در حال استفاده"), "hidden");
  // ناشناخته: مخفی، و هشدار
  assert.deepEqual(parseStatus("کارشناسی"), { status: "hidden", known: false });
});

test("سال ساخت از نوشته‌های پنل", () => {
  assert.equal(parseYear("2016-1394"), 1394);
  assert.equal(parseYear("1401 - 2022"), 1401);
  assert.equal(parseYear("12345"), null);
  assert.equal(parseYear("۱۴۰۳"), 1403);
  assert.equal(parseYear("1386"), 1386);
  assert.equal(parseYear("مدل 2024"), 2024);
  assert.equal(parseYear(""), null);
  assert.equal(parseYear("12"), null);
});
