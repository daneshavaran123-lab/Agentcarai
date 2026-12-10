// آزمون فهم نام خودرو روی متن‌هایی شبیه خروجی تبدیل گفتار به متن
// اجرا: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { buildVocab, parseCustomVocab, understandWith, vocabularyOf, type InventoryRow } from "./vocab";

// همان خودروهای نمونه‌ی نمایشگاه
const inventory: InventoryRow[] = [
  ["پژو", "۲۰۷"], ["پژو", "۲۰۶"], ["پژو", "پارس"], ["سایپا", "شاهین"], ["سایپا", "کوییک"],
  ["ایران خودرو", "دنا پلاس"], ["ایران خودرو", "تارا"], ["کرمان موتور", "جک S5"],
  ["مدیران خودرو", "فونیکس تیگو ۷ پرو"], ["تویوتا", "کمری"], ["هیوندای", "توسان"], ["سایپا", "پراید"],
].map(([brand, model]) => ({ brand, model, aliases: null }));

const vocab = buildVocab(parseCustomVocab("ایکس ۵۵ = ایکس پنجاه و پنج نیو"), inventory);
const understand = (text: string) => understandWith(vocab, text);

// متن شنیده‌شده → متن درست
const FIX: [string, string][] = [
  ["یه دویست و شیش تیپ پنج دارین؟", "یه پژو ۲۰۶ تیپ ۵ دارین؟"],
  ["دویست شیش دارین", "پژو ۲۰۶ دارین"],
  ["قیمت دویست و هفت چنده", "قیمت پژو ۲۰۷ چنده"],
  ["دویست و شیش و چهارصد و پنج دارین", "پژو ۲۰۶ و پژو ۴۰۵ دارین"],
  ["پراید صد و سی و یکه", "پراید ۱۳۱"],
  ["سلام جک اس فایو دارین؟", "سلام جک S5 دارین؟"],
  ["جک اس پنج اتوماتیک", "جک S5 اتوماتیک"],
  ["آی ایکس سی و پنج موجوده؟", "توسان موجوده؟"],
  ["هیوندا توسن میخواستم", "هیوندای توسان میخواستم"],
  ["طیبا دارین", "تیبا دارین"],
  ["کوئیک آر", "کوییک R"],
  ["دناپلاس دارین", "دنا پلاس دارین"],
  ["تیگو سون پرو", "فونیکس تیگو ۷ پرو"],
  ["Tiggo 7 Pro موجوده", "فونیکس تیگو ۷ پرو موجوده"],
  ["Peugeot 206", "پژو ۲۰۶"],
  ["سی اس سی و پنج", "CS35"],
  ["یه کامری میخوام", "یه کمری میخوام"],
  ["تویوتا کامری", "تویوتا کمری"],
  ["بی ام و ایکس پنج", "بی‌ام‌و X5"],
  ["ام وی ام ایکس بیست و دو", "ام‌وی‌ام X22"],
  ["مزدا تری", "مزدا ۳"],
  ["تندر نود", "تندر ۹۰"],
  ["ال نود", "تندر ۹۰"],
  ["هایما اس هفت", "هایما S7"],
  ["سی تری", "C3"],
  ["پرشیا", "پارس"],
  ["مدل نود و هشت باشه", "مدل ۹۸ باشه"],
  ["سال چهارصد و دو", "سال ۴۰۲"],
  ["ایکس پنجاه و پنج نیو", "ایکس ۵۵"],
];

// نباید تغییر کند
const KEEP = [
  "قیمتش دویست و شش میلیون",
  "دو میلیارد و چهارصد و پنج میلیون",
  "اسمم رعنا هست",
  "اسمم تارا هست",
  "یه دنیا ممنون",
  "ساعت پنج میام",
  "کی هفت بیام؟",
  "کی پنج بیام؟",
  "شماره‌م صفر نهصد و پونزده دویست و شش",
  "پارسال خریدم",
  "دویست و شش تا",
  "تو پارکینگ هست",
  "در ثانی",
  "۲۰۶ دارین؟",
  "کرولا دارین",
  "پرسید قیمتش چنده",
  "شیشه‌ش شکسته",
  "قیمتش سی سه میلیون کمتره",
  "سی سه سالمه",
  "شماره‌م صفر نهصد و پونزده سی سه",
  "سی و سه تومن",
  "سی‌وسه",
];

test("نام‌های گفتاری درست می‌شوند", () => {
  const failed = FIX.flatMap(([heard, want]) => {
    const got = understand(heard).text;
    return got === want ? [] : [`${heard}  →  ${got}  (انتظار: ${want})`];
  });
  assert.deepEqual(failed, []);
});

test("متن‌های معمولی دست نمی‌خورند", () => {
  const failed = KEEP.flatMap((t) => {
    const got = understand(t).text;
    return got === t ? [] : [`${t}  →  ${got}`];
  });
  assert.deepEqual(failed, []);
});

test("موجودی بر فهرست آماده مقدم است و ابهام گزارش می‌شود", () => {
  const s5 = understand("اس فایو دارین");
  assert.equal(s5.text, "جک S5 دارین");
  assert.ok(s5.matches[0].inStock);
  assert.ok(s5.hints.some((h) => h.includes("هایما S5")), s5.hints.join(" | "));

  const tiggo = understand("Tiggo 8");
  assert.equal(tiggo.text, "تیگو ۸");
  assert.ok(tiggo.hints.some((h) => h.includes("فونیکس تیگو ۸") && h.includes("چری تیگو ۸")), tiggo.hints.join(" | "));
});

test("اسم شخص با نام خودرو اشتباه نمی‌شود", () => {
  const u = understand("آقای شاهین هستم");
  assert.equal(u.matches.length, 0);
  assert.ok(u.hints.some((h) => h.includes("اسم شخص")));
});

test("نام نزدیک فقط یادداشت می‌شود", () => {
  const u = understand("تویوتا فورچنر دارین");
  assert.equal(u.text, "تویوتا فورچنر دارین");
  assert.ok(u.hints.some((h) => h.includes("فورچونر")), u.hints.join(" | "));
});

test("نام‌های دیگرِ ستون اکسل", () => {
  const v = buildVocab([], [{ brand: "هیوندای", model: "النترا", aliases: "النتره، الانترای جدید" }]);
  assert.equal(understandWith(v, "الانترای جدید دارین").text, "هیوندای النترا دارین");

  // برند و مدل جدا («دیگنیتی» | «پرایم») و نام دیگرِ کوتاه: کلمه‌ی بعدی تکرار نشود
  const d = buildVocab([], [{ brand: "دیگنیتی", model: "پرایم", aliases: "دیگنتی" }]);
  assert.equal(understandWith(d, "دیگنتی پرایم دارین؟").text, "دیگنیتی پرایم دارین؟");
  assert.equal(understandWith(d, "دیگنتی دارین؟").text, "دیگنیتی پرایم دارین؟");
  assert.equal(understandWith(d, "دیگنیتی پرایم دارین؟").text, "دیگنیتی پرایم دارین؟");
});

test("متن راهنمای تبدیل گفتار: نام‌های موجودی آخر و در سقف طول", () => {
  const { names, prompt } = vocabularyOf(vocab, 300);
  assert.equal(names[0], "ایکس ۵۵");
  assert.ok(prompt.length <= 300, String(prompt.length));
  assert.ok(prompt.trimEnd().endsWith("ایکس ۵۵."), prompt);
  assert.ok(prompt.includes("پژو ۲۰۶"));
});

test("مثال‌های مشخصات پروژه: C3، X55، ۲۰۷، تیگو ۷", () => {
  const inv: InventoryRow[] = [
    ["پژو", "۲۰۷"], ["ام وی ام", "X55"], ["مدیران خودرو", "فونیکس تیگو ۷ پرو"], ["چری", "تیگو ۷"],
  ].map(([brand, model]) => ({ brand, model, aliases: null }));
  const v = buildVocab([], inv);
  const names = (t: string) => understandWith(v, t).matches.flatMap((m) => [...m.names, ...(m.alternatives ?? [])]);

  // «سی تری» و «سی سه» هم برلیانس است هم سیتروئن: هر دو گزارش می‌شوند تا منشی بپرسد
  for (const t of ["سی تری دارین", "سی سه دارین"]) {
    const n = names(t);
    assert.ok(n.includes("سیتروئن C3") && n.includes("برلیانس C3"), `${t}: ${n.join(" / ")}`);
  }
  for (const t of ["سیتروئن سی سه دارین", "سیتروئن سی تری دارین"]) {
    const u = understandWith(v, t);
    assert.equal(u.text, "سیتروئن C3 دارین");
    assert.deepEqual(u.matches.map((m) => m.names), [["سیتروئن C3"]]);
  }
  for (const t of ["ایکس پنجاه و پنج", "ام وی ام ایکس ۵۵", "ام وی ام ایکس پنجاه و پنج"]) {
    assert.deepEqual(names(t), ["ام وی ام X55"], t);
  }
  assert.deepEqual(names("دویست و هفت"), ["پژو ۲۰۷"]);
  for (const t of ["تیگو هفت دارین", "تیگو سون"]) {
    const n = names(t);
    assert.ok(n.includes("چری تیگو ۷") && n.includes("فونیکس تیگو ۷"), `${t}: ${n.join(" / ")}`);
  }
});
