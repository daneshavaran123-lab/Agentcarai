// Piper (متن به گفتار روی سرور خودمان) و صدای فارسی Ganji را در web/piper می‌گذارد.
//
// در ساخت لیارا (npm run build) اجرا می‌شود، ولی فقط اگر فایل نشانه‌ی .piper-fetch کنار package.json باشد؛
// گردش‌کار استقرار گیت‌هاب این فایل را پیش از آپلود می‌سازد. پس فایل‌های بزرگ از گیت‌هاب به لیارا آپلود نمی‌شوند،
// سرور ساخت لیارا یک بار هنگام ساخت دانلودشان می‌کند و هنگام مکالمه چیزی دانلود نمی‌شود.
// اجرای دستی: node scripts/fetch-piper.mjs --force
//
// هر خطایی فقط هشدار است: ساخت برنامه ادامه پیدا می‌کند و «وضعیت سرور» نشان می‌دهد Piper نصب نیست.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEST = path.join(ROOT, "piper");
const VOICE = "fa_IR-ganji-medium";

const PIPER = {
  url: "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz",
  sha256: "a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992",
};
// صدا: اول از نسخه‌ی همین مخزن در گیت‌هاب (Releases)، اگر نشد از مخزن اصلی صداها (commit ثابت)
const VOICE_SOURCES = [
  "https://github.com/daneshavaran123-lab/Agentcarai/releases/download/piper-voice-ganji-v1",
  "https://huggingface.co/rhasspy/piper-voices/resolve/a71e68ee0ba811eb9dccd018bcc7c824aaf3ac3e/fa/fa_IR/ganji/medium",
];
const VOICE_SHA256 = "6a98504bb77dc2fd3a863c977d37e67a6a525fdf661917385d569a3ff78e6cae";

const log = (m) => console.log(`[piper] ${m}`);
const warn = (m) => console.log(`[piper] warning: ${m}`);

async function download(url, file, tries = 3) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      const t0 = Date.now();
      const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(10 * 60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      writeFileSync(file, buf);
      log(`downloaded ${path.basename(file)} (${(buf.length / 1048576).toFixed(1)} MB in ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      return buf;
    } catch (e) {
      last = e;
      warn(`${new URL(url).host}: ${e instanceof Error ? e.message : e} (try ${i}/${tries})`);
    }
  }
  throw last;
}

const sha = (buf) => createHash("sha256").update(buf).digest("hex");

async function main() {
  const force = process.argv.includes("--force");
  if (!force && !existsSync(path.join(ROOT, ".piper-fetch"))) return;
  if (existsSync(path.join(DEST, "piper")) && existsSync(path.join(DEST, `${VOICE}.onnx`))) {
    log("already present");
    return;
  }
  if (process.platform !== "linux" || process.arch !== "x64") {
    warn(`this Piper build is for linux x64, not ${process.platform} ${process.arch}`);
    return;
  }
  const tmp = mkdtempSync(path.join(os.tmpdir(), "piper-"));
  try {
    const tgz = path.join(tmp, "piper.tgz");
    const prog = await download(PIPER.url, tgz);
    if (sha(prog) !== PIPER.sha256) throw new Error("Piper download has the wrong sha256");

    const staging = path.join(tmp, "out");
    mkdirSync(staging);
    execFileSync("tar", ["xzf", tgz, "-C", staging, "--strip-components=1"]);
    // چیزهایی که صدای فارسی لازم ندارد: مدل اعراب‌گذاری عربی، ابزارهای جانبی، واژه‌نامه‌ی زبان‌های دیگر
    for (const f of ["libtashkeel_model.ort", "espeak-ng", "piper_phonemize", "pkgconfig"]) rmSync(path.join(staging, f), { recursive: true, force: true });
    const data = path.join(staging, "espeak-ng-data");
    for (const f of readdirSync(data)) if (f.endsWith("_dict") && f !== "fa_dict") rmSync(path.join(data, f));
    // پیوندهای نمادین به فایل معمولی (کپی خروجی Next.js و ساخت لیارا ممکن است نگهشان ندارند)
    for (const link of ["libespeak-ng.so.1", "libpiper_phonemize.so.1"]) {
      const p = path.join(staging, link);
      const real = realpathSync(p);
      rmSync(p);
      renameSync(real, p);
    }
    for (const f of ["libespeak-ng.so", "libpiper_phonemize.so", "libonnxruntime.so"]) rmSync(path.join(staging, f), { force: true });

    let voiceOk = false;
    for (const base of VOICE_SOURCES) {
      try {
        const onnx = await download(`${base}/${VOICE}.onnx`, path.join(staging, `${VOICE}.onnx`), 2);
        if (sha(onnx) !== VOICE_SHA256) throw new Error("voice download has the wrong sha256");
        await download(`${base}/${VOICE}.onnx.json`, path.join(staging, `${VOICE}.onnx.json`), 2);
        await download(`${base}/MODEL_CARD`, path.join(staging, "MODEL_CARD"), 2).catch(() => undefined);
        voiceOk = true;
        break;
      } catch (e) {
        warn(`voice from ${new URL(base).host} failed: ${e instanceof Error ? e.message : e}`);
      }
    }
    if (!voiceOk) throw new Error("could not download the Ganji voice");

    rmSync(DEST, { recursive: true, force: true });
    renameSync(staging, DEST);
    try {
      log(`Piper ${execFileSync(path.join(DEST, "piper"), ["--version"]).toString().trim()} runs here`);
    } catch (e) {
      warn(`Piper does not run on this build machine (${e instanceof Error ? e.message.split("\n")[0] : e}); it may still run on the app server`);
    }
    const size = readdirSync(DEST).reduce((n, f) => n + (statSync(path.join(DEST, f)).isFile() ? statSync(path.join(DEST, f)).size : 0), 0);
    log(`ready in web/piper (${(size / 1048576).toFixed(0)} MB)`);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => {
  warn(`${e instanceof Error ? e.message : e}. The app is built without Piper; the status page will say it is not installed.`);
  rmSync(DEST, { recursive: true, force: true });
});
