#!/usr/bin/env bash
# Piper (متن به گفتار روی سرور خودمان) و صدای فارسی Ganji را در web/piper می‌گذارد.
# این پوشه در گیت نیست؛ گردش‌کار استقرار لیارا پیش از آپلود همین اسکریپت را اجرا می‌کند
# تا مدل هنگام مکالمه دانلود نشود. اجرا: bash scripts/fetch-piper.sh
set -euo pipefail
cd "$(dirname "$0")/.."

PIPER_RELEASE=2023.11.14-2
PIPER_SHA256=a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992
VOICE=fa_IR-ganji-medium
# نسخه‌ی ثابت مخزن صداها؛ برای به‌روزرسانی، شناسه‌ی commit تازه و sha256 تازه را بگذارید
VOICES_REV="${PIPER_VOICES_REV:-a71e68ee0ba811eb9dccd018bcc7c824aaf3ac3e}"
VOICE_SHA256="${PIPER_VOICE_SHA256:-6a98504bb77dc2fd3a863c977d37e67a6a525fdf661917385d569a3ff78e6cae}"
DEST=piper

if [ -x "$DEST/piper" ] && [ -s "$DEST/$VOICE.onnx" ]; then
  echo "Piper is already in $DEST"
  exit 0
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
get() { curl -fsSL --retry 4 --retry-delay 3 -o "$1" "$2"; }

get "$tmp/piper.tgz" "https://github.com/rhasspy/piper/releases/download/$PIPER_RELEASE/piper_linux_x86_64.tar.gz"
echo "$PIPER_SHA256  $tmp/piper.tgz" | sha256sum -c -

rm -rf "$DEST" && mkdir -p "$DEST"
tar xzf "$tmp/piper.tgz" -C "$DEST" --strip-components=1
# چیزهایی که صدای فارسی لازم ندارد: مدل اعراب‌گذاری عربی، ابزارهای جانبی، واژه‌نامه‌ی زبان‌های دیگر
rm -rf "$DEST/libtashkeel_model.ort" "$DEST/espeak-ng" "$DEST/piper_phonemize" "$DEST/pkgconfig"
find "$DEST/espeak-ng-data" -maxdepth 1 -name '*_dict' ! -name 'fa_dict' -delete
# پیوندهای نمادین به فایل معمولی (در کپی خروجی Next.js و ساخت لیارا ممکن است از بین بروند)
(cd "$DEST" && for l in libespeak-ng.so.1 libpiper_phonemize.so.1; do
  real=$(readlink -f "$l"); rm -f "$l"; mv "$real" "$l"
done && rm -f libespeak-ng.so libpiper_phonemize.so libonnxruntime.so)

base="https://huggingface.co/rhasspy/piper-voices/resolve/$VOICES_REV/fa/fa_IR/ganji/medium"
get "$DEST/$VOICE.onnx" "$base/$VOICE.onnx"
get "$DEST/$VOICE.onnx.json" "$base/$VOICE.onnx.json"
get "$DEST/MODEL_CARD" "$base/MODEL_CARD"
if [ -n "$VOICE_SHA256" ]; then
  echo "$VOICE_SHA256  $DEST/$VOICE.onnx" | sha256sum -c -
else
  sha256sum "$DEST/$VOICE.onnx"
fi

"$DEST/piper" --version >/dev/null 2>&1 || { echo "::warning::Piper does not run on this machine (it still may on the server)"; }
du -sh "$DEST"
