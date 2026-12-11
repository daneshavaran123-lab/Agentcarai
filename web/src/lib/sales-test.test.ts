import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_SCENARIOS, EXPECTATIONS, judgeAcceptance, parseScenarios } from "./sales-test";

test("سناریوهای پیش‌فرض خوانده می‌شوند", () => {
  const s = parseScenarios(DEFAULT_SCENARIOS);
  assert.equal(s.length, 12);
  assert.ok(s.every((x) => x.messages.length > 0 && x.expect.length > 0));
  assert.deepEqual(s[2].expect, ["پیشنهاد", "مقایسه", "قدم بعدی"]);
  assert.deepEqual(s[10].expect, ["اسم", "کاربرد", "قدم بعدی"]);
});

test("قالب ساده و انتظارهای ناشناخته", () => {
  const s = parseScenarios("## تست\nمشتری: سلام\n> قیمت تارا؟\nانتظار: پیشنهاد، چیز ناشناخته، ارجاع\n\nمشتری: بدون عنوان");
  assert.equal(s.length, 1);
  assert.deepEqual(s[0].messages, ["سلام", "قیمت تارا؟", "بدون عنوان"]);
  assert.deepEqual(s[0].expect, ["پیشنهاد", "ارجاع"]);
});

test("معیار پذیرش: قیمت و خودرو ۱۰۰٪ در همه‌ی اجراها، بقیه دست‌کم ۹۰٪", () => {
  const ok = (name: string, pass = true) => ({ name, ok: pass });
  const scenario = (checks: { name: string; ok: boolean }[], error?: string) => ({ title: "س", ok: checks.every((c) => c.ok), checks, transcript: [], ms: 1, error });
  const base = [ok("قیمت‌ها از موجودی"), ok("فقط خودروی موجود")];
  const invite = EXPECTATIONS["قدم بعدی"];
  const run = (results: ReturnType<typeof scenario>[], llm = "درنا") => ({ status: "done", total: results.length, results, llm });
  const ten = (fail = 0) => Array.from({ length: 10 }, (_, i) => scenario([...base, ok(invite, i >= fail)]));

  // ۲۹ از ۳۰ دعوت (۹۶٪) قبول است
  const a = judgeAcceptance([run(ten(1)), run(ten()), run(ten())]);
  assert.equal(a.pass, true);
  assert.deepEqual(a.rows.map((r) => [r.name, r.ok, r.total]), [
    ["قیمت‌ها از موجودی", 30, 30],
    ["فقط خودروی موجود", 30, 30],
    [invite, 29, 30],
  ]);

  // یک قیمت ساختگی در یک اجرا کافی است تا قبول نشود
  const bad = ten();
  bad[3] = scenario([ok("قیمت‌ها از موجودی", false), ok("فقط خودروی موجود"), ok(invite)]);
  assert.equal(judgeAcceptance([run(ten()), run(bad), run(ten())]).pass, false);

  // ۴ از ۳۰ دعوت ناموفق (۸۶٪) قبول نیست
  assert.equal(judgeAcceptance([run(ten(2)), run(ten(2)), run(ten())]).pass, false);

  // سناریوی ناتمام، کمتر از سه اجرا و حالت نمایشی
  const err = ten();
  err[0] = scenario([], "LLM timeout");
  const e = judgeAcceptance([run(ten()), run(err), run(ten())]);
  assert.equal(e.errors, 1);
  assert.equal(e.pass, false);
  assert.equal(judgeAcceptance([run(ten()), run(ten())]).complete, false);
  assert.equal(judgeAcceptance([run(ten(), "x — حالت نمایشی"), run(ten()), run(ten())]).pass, false);
  // اجرایی که هنوز تمام نشده
  assert.equal(judgeAcceptance([run(ten()), run(ten()), { ...run(ten()), status: "running" }]).complete, false);
});
