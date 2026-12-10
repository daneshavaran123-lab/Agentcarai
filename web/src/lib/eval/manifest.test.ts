import { test } from "node:test";
import assert from "node:assert/strict";
import { fileKey, parseCsv, parseManifest } from "./manifest";

test("CSV با نقل‌قول و جداکننده‌های مختلف", () => {
  assert.deepEqual(parseCsv('a,b\n"x, y",z\r\n'), [["a", "b"], ["x, y", "z"]]);
  assert.deepEqual(parseCsv("a;b\n1;2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseCsv('a,b\n"he said ""hi""",2'), [["a", "b"], ['he said "hi"', "2"]]);
});

test("فهرست نمونه‌ها با عنوان فارسی", async () => {
  const csv = "\uFEFFفایل,متن,خودرو,برچسب\nrec1.wav,یه سی تری میخوام,سیتروئن C3,مشهدی\nrec2.m4a,سلام,,\n";
  const rows = await parseManifest(Buffer.from(csv), "list.csv");
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { file: "rec1.wav", text: "یه سی تری میخوام", car: "سیتروئن C3", tags: "مشهدی" });
  await assert.rejects(parseManifest(Buffer.from("x,y\n1,2"), "a.csv"));
  assert.equal(fileKey("C:\\rec\\Rec 01.WAV"), fileKey("rec 01"));
});
