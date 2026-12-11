import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// یک Piper ساختگی که همان قرارداد --json-input را دارد: هر خط JSON ⇒ فایل WAV و چاپ مسیرش
const FAKE = `#!/usr/bin/env node
const fs = require("fs");
if (!process.argv.includes("--json-input")) process.exit(3);
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const j = JSON.parse(line);
  if (j.text.includes("CRASH")) { process.stderr.write("boom from piper\\n"); process.exit(1); }
  if (j.text.includes("HANG")) return;
  const h = Buffer.alloc(44); h.write("RIFF", 0, "latin1"); h.write("WAVE", 8, "latin1");
  fs.writeFileSync(j.output_file, Buffer.concat([h, Buffer.from(j.text)]));
  process.stdout.write(j.output_file + "\\n");
});
`;

test("Piper: یک پردازه، نوبت جمله‌ها، شروع دوباره بعد از خطا و گیر کردن", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "piper-test-"));
  writeFileSync(path.join(dir, "piper"), FAKE);
  chmodSync(path.join(dir, "piper"), 0o755);
  writeFileSync(path.join(dir, "fa_IR-ganji-medium.onnx"), "x");
  const before = { dir: process.env.PIPER_DIR, timeout: process.env.PIPER_TIMEOUT_MS };
  process.env.PIPER_DIR = dir;
  process.env.PIPER_TIMEOUT_MS = "2000";
  try {
    const { PiperTts, piperInstall, piperText } = await import("./providers/piper");
    assert.deepEqual(piperInstall(), { dir, voice: "fa_IR-ganji-medium" });
    assert.equal(piperText("سلام\nخوبید؟   بله"), "سلام خوبید؟ بله");
    const tts = new PiperTts();
    // دو جمله هم‌زمان: هر کدام صدای خودش را می‌گیرد
    const [a, b] = await Promise.all([tts.synthesize("جمله‌ی اول"), tts.synthesize("جمله‌ی دوم")]);
    assert.equal(a.mime, "audio/wav");
    assert.equal(a.audio.subarray(44).toString(), "جمله‌ی اول");
    assert.equal(b.audio.subarray(44).toString(), "جمله‌ی دوم");
    // اگر Piper بسته شد، خطا با متن خودش برمی‌گردد و جمله‌ی بعد با پردازه‌ی تازه ساخته می‌شود
    await assert.rejects(tts.synthesize("CRASH"), /Piper بسته شد.*boom from piper/);
    assert.equal((await tts.synthesize("بعد از خطا")).audio.subarray(44).toString(), "بعد از خطا");
    // گیر کردن: بعد از زمان مجاز خطا می‌دهد و باز کار می‌کند
    await assert.rejects(tts.synthesize("HANG"), /صدا نساخت/);
    assert.equal((await tts.synthesize("باز هم")).audio.subarray(44).toString(), "باز هم");
    await assert.rejects(tts.synthesize("   "), /متنی برای خواندن نیست/);
  } finally {
    process.env.PIPER_DIR = before.dir ?? "";
    process.env.PIPER_TIMEOUT_MS = before.timeout ?? "";
    if (!before.dir) delete process.env.PIPER_DIR;
    if (!before.timeout) delete process.env.PIPER_TIMEOUT_MS;
  }
});

test("Piper نصب نیست: پیام روشن، بدون اجرای چیزی", async () => {
  const before = process.env.PIPER_DIR;
  process.env.PIPER_DIR = path.join(os.tmpdir(), "no-piper-here");
  try {
    const { PiperTts, piperInstall } = await import("./providers/piper");
    if (piperInstall()) return; // اگر روی همین ماشین piper کنار پروژه باشد
    await assert.rejects(new PiperTts().synthesize("سلام"), /Piper روی این سرور نصب نیست/);
  } finally {
    if (before === undefined) delete process.env.PIPER_DIR;
    else process.env.PIPER_DIR = before;
  }
});
