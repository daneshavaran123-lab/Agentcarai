import { test } from "node:test";
import assert from "node:assert/strict";
import { jsonObjectsIn, parseModelOutput } from "./json-mode";

test("قالب استاندارد: پاسخ و ابزار", () => {
  assert.deepEqual(parseModelOutput('{"type":"reply","text":"بله، داریم.","end_call":false}'), { kind: "reply", text: "بله، داریم.", endCall: false });
  assert.deepEqual(parseModelOutput('{"type":"tool","name":"search_cars","args":{"brand":"تارا"}}'), {
    kind: "tool",
    name: "search_cars",
    args: { brand: "تارا" },
  });
});

test("بلوک کد، متن اضافه و بخش فکر کردن", () => {
  assert.deepEqual(parseModelOutput('```json\n{"type":"reply","text":"سلام"}\n```'), { kind: "reply", text: "سلام", endCall: false });
  assert.deepEqual(parseModelOutput('حتماً، بررسی می‌کنم: {"type":"tool","name":"suggest_cars","args":{}} '), { kind: "tool", name: "suggest_cars", args: {} });
  assert.deepEqual(parseModelOutput('<think>باید موجودی را ببینم {x}</think>\n{"type":"tool","name":"search_cars","args":{}}'), {
    kind: "tool",
    name: "search_cars",
    args: {},
  });
});

test("چند JSON پشت سر هم: اولی ملاک است", () => {
  const out = parseModelOutput('{"type":"tool","name":"search_cars","args":{"max_price":1500000000}}\n{"type":"reply","text":"این‌ها رو داریم"}');
  assert.deepEqual(out, { kind: "tool", name: "search_cars", args: { max_price: 1500000000 } });
});

test("نام‌های دیگر کلیدها و args رشته‌ای", () => {
  assert.deepEqual(parseModelOutput('{"tool":"compare_cars","arguments":"{\\"codes\\":[\\"A1\\",\\"B2\\"]}"}'), {
    kind: "tool",
    name: "compare_cars",
    args: { codes: ["A1", "B2"] },
  });
  assert.deepEqual(parseModelOutput('{"type":"function","function":{"name":"request_callback","arguments":{"phone":"09000000001"}}}'), {
    kind: "tool",
    name: "request_callback",
    args: { phone: "09000000001" },
  });
  assert.deepEqual(parseModelOutput('{"reply":"خداحافظ","endCall":true}'), { kind: "reply", text: "خداحافظ", endCall: true });
  // نام مشتری با کلید name ابزار نیست
  assert.deepEqual(parseModelOutput('{"name":"رضا","text":"چشم آقا رضا"}'), { kind: "reply", text: "چشم آقا رضا", endCall: false });
});

test("کاما و آکولاد داخل رشته", () => {
  assert.deepEqual(parseModelOutput('{"type":"reply","text":"قیمت {تارا} یک میلیارد است",}'), {
    kind: "reply",
    text: "قیمت {تارا} یک میلیارد است",
    endCall: false,
  });
  assert.equal(jsonObjectsIn('a {"t":"}"} b {"u":1}').length, 2);
});

test("متن معمولی گفته می‌شود؛ JSON خراب یا خالی نه", () => {
  assert.deepEqual(parseModelOutput("بله، تارا داریم."), { kind: "text", text: "بله، تارا داریم." });
  assert.deepEqual(parseModelOutput('{"type":"reply","text":"بله تارا'), { kind: "invalid" });
  assert.deepEqual(parseModelOutput('type: "tool", name: search_cars'), { kind: "invalid" });
  assert.deepEqual(parseModelOutput('{"type":"reply","text":""}'), { kind: "invalid" });
  assert.deepEqual(parseModelOutput("   "), { kind: "invalid" });
  assert.deepEqual(parseModelOutput("<think>فقط فکر</think>"), { kind: "invalid" });
});
