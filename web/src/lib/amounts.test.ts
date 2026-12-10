import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmounts } from "./amounts";

test("مبلغ‌ها با حروف، رقم و جداکننده", () => {
  assert.deepEqual(parseAmounts("یک میلیارد و صد و پنجاه میلیون تومان"), [1_150_000_000]);
  assert.deepEqual(parseAmounts("قیمتش ۱٬۱۵۰٬۰۰۰٬۰۰۰ تومانه"), [1_150_000_000]);
  assert.deepEqual(parseAmounts("حدود ۲٫۵ میلیارد"), [2_500_000_000]);
  assert.deepEqual(parseAmounts("تا یک و نیم میلیارد"), [1_500_000_000]);
  assert.deepEqual(parseAmounts("دو میلیارد و پونصد"), [2_500_000_000]);
  assert.deepEqual(parseAmounts("بین ۸۰۰ میلیون تا ۱ میلیارد"), [800_000_000, 1_000_000_000]);
  assert.deepEqual(parseAmounts("1150000000"), [1_150_000_000]);
});

test("شماره، سال و کارکرد مبلغ نیستند", () => {
  assert.deepEqual(parseAmounts("شماره‌م ۰۹۱۵۱۲۳۴۵۶۷ هست"), []);
  const small = parseAmounts("مدل ۱۴۰۳ با چهل و پنج هزار کیلومتر کارکرد").filter((n) => n >= 10_000_000);
  assert.deepEqual(small, []);
  assert.deepEqual(parseAmounts("پژو دویست و هفت").filter((n) => n >= 10_000_000), []);
});

test("شکل محاوره‌ای: «میلیارده»، «میلیونی»", () => {
  assert.deepEqual(parseAmounts("بودجه‌م حدود یک و نیم میلیارده"), [1_500_000_000]);
  assert.deepEqual(parseAmounts("یه ماشین هشتصد میلیونی می‌خوام"), [800_000_000]);
  assert.deepEqual(parseAmounts("تا دو میلیارد تومنه"), [2_000_000_000]);
});
