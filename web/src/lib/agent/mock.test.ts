import { test } from "node:test";
import assert from "node:assert/strict";
import { mockChat, nameFrom } from "./mock";
import type { ChatMessage } from "../providers/llm";

test("اسم مشتری از جمله‌های رایج خوانده می‌شود", () => {
  assert.deepEqual(nameFrom("اسمم رضاست، شماره‌م ۰۹۰۰۰۰۰۰۰۰۱", false), { name: "رضا" });
  assert.deepEqual(nameFrom("اسم من علی رضایی هست", false), { name: "علی رضایی" });
  assert.deepEqual(nameFrom("سلام، خانم احمدی هستم", false), { name: "احمدی", title: "خانم" });
  assert.deepEqual(nameFrom("آقای محمدی", false), { name: "محمدی", title: "آقای" });
  // فقط وقتی همین الان اسمش را پرسیدیم
  assert.deepEqual(nameFrom("رضایی هستم", true), { name: "رضایی" });
  assert.deepEqual(nameFrom("مریم", true), { name: "مریم" });
  assert.deepEqual(nameFrom("علی رضایی هستم", true), { name: "علی رضایی" });
  assert.deepEqual(nameFrom("من سارا هستم", true), { name: "سارا" });
  assert.deepEqual(nameFrom("سلام، آرش", true), { name: "آرش" });
  assert.equal(nameFrom("رضایی هستم", false), null);
});

test("چیزی که اسم نیست، اسم حساب نمی‌شود", () => {
  assert.equal(nameFrom("دنبال ماشین هستم", true), null);
  assert.equal(nameFrom("۲۰۶ دارین؟", true), null);
  assert.equal(nameFrom("نمیگم", true), null);
  assert.equal(nameFrom("چرا؟", true), null);
  assert.equal(nameFrom("تیبا", true), null);
  assert.equal(nameFrom("من دنبال یه ماشین خانوادگی هستم", false), null);
  // جواب سؤال «اسم شریفتون؟» نیست: درخواست مقایسه
  assert.equal(nameFrom("این‌ها رو با هم مقایسه کن، کدوم بهتره؟", true), null);
  assert.equal(nameFrom("این‌ها رو با هم مقایسه کن", true), null);
  assert.equal(nameFrom("تارا خوبه", true), null);
  assert.equal(nameFrom("فردا ساعت پنج میام", true), null);
});

const SYSTEM = "تو دستیار هوشمند فروش «نمایشگاه» هستی.\n# موجودی کلی نمایشگاه\n۳ خودروی موجود. برندها و مدل‌ها: پژو (۲۰۶).";
const turn = (history: ChatMessage[]) => JSON.parse(mockChat([{ role: "system", content: SYSTEM }, ...history]));
const said = (text: string): ChatMessage => ({ role: "assistant", content: JSON.stringify({ type: "reply", text, end_call: false }) });

test("فروشنده اسم را یک بار و طبیعی می‌پرسد و بعد سراغ نیاز می‌رود", () => {
  const first = turn([said("سلام، بفرمایید."), { role: "user", content: "سلام" }]);
  assert.match(first.text, /با کی صحبت می‌کنم/);
  const name = turn([said("سلام، بفرمایید."), { role: "user", content: "سلام" }, said(first.text), { role: "user", content: "رضایی هستم" }]);
  assert.deepEqual(name, { type: "tool", name: "save_customer_info", args: { name: "رضایی" } });
});

test("مدل ناموجود: صادقانه، با پیشنهاد مشابه و پرسیدن کاربرد", () => {
  const history: ChatMessage[] = [
    said("سلام، بفرمایید."),
    { role: "user", content: "تویوتا کمری دارین؟" },
    { role: "assistant", content: JSON.stringify({ type: "tool", name: "search_cars", args: { query: "تویوتا" } }) },
    {
      role: "user",
      content: `[نتیجه‌ی ابزار search_cars]: ${JSON.stringify({
        count: 0,
        cars: [],
        requested_not_in_stock: "تویوتا",
        similar_cars: [{ code: "A1", title: "هیوندای سوناتا", year: 2018, mileage_text: "۶۰ هزار کیلومتر", price_text: "دو میلیارد تومان" }],
      })}`,
    },
  ];
  const r = turn(history);
  assert.match(r.text, /این مدل رو نداریم/);
  assert.match(r.text, /مشابه/);
  assert.match(r.text, /هیوندای سوناتا/);
  assert.match(r.text, /برای چه کاری/);
  // «باشه» به پیشنهاد خبر دادن: اسم و شماره را می‌خواهد
  const yes = turn([...history, said(r.text), { role: "user", content: "باشه" }]);
  assert.match(yes.text, /شماره/);
  const saved = turn([...history, said(r.text), { role: "user", content: "باشه" }, said(yes.text), { role: "user", content: "رضا ۰۹۱۲۰۰۰۰۰۰۰" }]);
  assert.equal(saved.name, "save_customer_info");
  assert.equal(saved.args.name, "رضا");
  assert.equal(saved.args.notify_when_available, true);
});

test("مدل ناموجود بدون مشابه: کاربرد و بودجه را می‌پرسد", () => {
  const r = turn([
    { role: "user", content: "بنز دارین؟" },
    { role: "user", content: `[نتیجه‌ی ابزار search_cars]: ${JSON.stringify({ count: 0, cars: [], requested_not_in_stock: "بنز", similar_cars: [] })}` },
  ]);
  assert.match(r.text, /نداریم/);
  assert.match(r.text, /برای چه کاری و با چه بودجه‌ای/);
});
