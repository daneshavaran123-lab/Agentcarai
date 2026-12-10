import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedAmounts, amountsInJson, inNegativeSentence, unknownAmounts } from "./guard";

const tool = { cars: [{ price_toman: 1_150_000_000, price_text: "یک میلیارد و صد و پنجاه میلیون تومان" }, { price_toman: 950_000_000 }] };

test("قیمت از نتیجه‌ی ابزار مجاز است؛ قیمت ساختگی نه", () => {
  const allowed = allowedAmounts([...amountsInJson(tool), 1_200_000_000]);
  assert.deepEqual(unknownAmounts("قیمتش یک میلیارد و صد و پنجاه میلیون تومانه", allowed), []);
  // گرد کردن کوچک مجاز است
  assert.deepEqual(unknownAmounts("حدود ۱٫۱۵ میلیارد", allowed), []);
  // اختلاف دو قیمت («دویست میلیون ارزان‌تر») و بودجه‌ی مشتری
  assert.deepEqual(unknownAmounts("پارس دویست میلیون ارزون‌تره و پنجاه میلیون زیر بودجه‌تونه", allowed), []);
  assert.deepEqual(unknownAmounts("قیمتش یک میلیارد و ششصد میلیون تومانه", allowed), [1_600_000_000]);
  assert.deepEqual(unknownAmounts("با چهل و پنج هزار کیلومتر کارکرد، مدل ۱۴۰۱", allowed), []);
});

test("جمله‌ی منفی درباره‌ی خودروی ناموجود اشکال ندارد", () => {
  assert.equal(inNegativeSentence("متأسفانه بنز فعلاً نداریم. ولی تارا داریم.", "بنز"), true);
  assert.equal(inNegativeSentence("بنز کلاس E داریم با قیمت خوب.", "بنز"), false);
});
