import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyReply, readBack } from "./confirm";
import type { CarUnderstanding } from "../cars/vocab";

const said = (heard: string, name: string): CarUnderstanding => ({
  text: heard,
  changed: false,
  hints: [],
  matches: [{ heard, text: heard, names: [name], source: "catalog", inStock: false, changed: false }],
});

test("بله، نه، یا چیز دیگر", () => {
  for (const t of ["بله", "آره درسته", "بله ممنون", "دقیقاً", "آره همینه", "بله، ثبت کنید", "اوکی", "بعله درسته خانم"]) {
    assert.equal(classifyReply(t), "yes", t);
  }
  for (const t of ["نه", "نه اشتباهه", "خیر", "نخیر شماره‌م فرق داره", "اشتباه شد", "درست نیست"]) {
    assert.equal(classifyReply(t), "no", t);
  }
  for (const t of ["بله ولی ساعت شش", "فردا ساعت پنج میام", "قیمتش چنده؟", "صفر نه یک دو"]) {
    assert.equal(classifyReply(t), "other", t);
  }
});

test("بله همراه نام همان خودرو هم تأیید است", () => {
  assert.equal(classifyReply("آره همون سی سه", said("سی سه", "سیتروئن C3"), ["سیتروئن C3"]), "yes");
  assert.equal(classifyReply("سیتروئن سی سه", said("سیتروئن سی سه", "سیتروئن C3"), ["سیتروئن C3"]), "yes");
  assert.equal(classifyReply("نه، برلیانس سی سه", said("برلیانس سی سه", "برلیانس C3"), ["سیتروئن C3"]), "no");
  assert.equal(classifyReply("بله برلیانس سی سه", said("برلیانس سی سه", "برلیانس C3"), ["سیتروئن C3"]), "other");
});

test("متن بازخوانی", () => {
  const appt = readBack("book_appointment", { kind: "test_drive", name: "رضا" }, { cars: ["پژو ۲۰۷"], when: "2026-12-12 17:00", phone: "09151234567" }, true);
  assert.match(appt, /تست/);
  assert.match(appt, /پژو ۲۰۷/);
  assert.match(appt, /ساعت/);
  assert.match(appt, /به نام رضا/);
  assert.match(appt, /صفر نهصد و پانزده/);
  const chat = readBack("save_customer_info", {}, { cars: ["سیتروئن C3"], phone: "09151234567" }, false);
  assert.equal(chat, "درخواست سیتروئن C3، با شماره‌ی 09151234567");
});
