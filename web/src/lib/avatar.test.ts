import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRange, sniffVideo, toAvatarView } from "./avatar";
import type { AvatarSettings } from "./settings";

// همان پیش‌فرض settings.ts (بدون بارگذاری اتصال پایگاه داده)
const DEFAULT_AVATAR: AvatarSettings = {
  enabled: true,
  style: "builtin",
  name: "",
  character: "female",
  color: "#1d4ed8",
  imageId: null,
  talkingImageId: null,
  idleVideoId: null,
  talkingVideoId: null,
};

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));

test("نوع ویدئو از روی محتوای فایل، نه پسوند", () => {
  assert.equal(sniffVideo(bytes([0, 0, 0, 0x20], "ftypisom", [0, 0, 2, 0])), "video/mp4");
  assert.equal(sniffVideo(bytes([0, 0, 0, 0x1c], "ftypmp42", [0, 0, 0, 0])), "video/mp4");
  assert.equal(sniffVideo(bytes([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42])), "video/webm");
  // MOV آیفون پذیرفته نمی‌شود
  assert.equal(sniffVideo(bytes([0, 0, 0, 0x14], "ftypqt  ", [0, 0, 0, 0])), null);
  // تصویر یا فایل بی‌ربط
  assert.equal(sniffVideo(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0])), null);
  assert.equal(sniffVideo(bytes("<html><body>")), null);
  assert.equal(sniffVideo(new Uint8Array(0)), null);
});

test("درخواست بازه‌ای برای پخش ویدئو در سافاری", () => {
  assert.equal(parseRange(null, 1000), null);
  assert.deepEqual(parseRange("bytes=0-1", 1000), { start: 0, end: 1 });
  assert.deepEqual(parseRange("bytes=100-", 1000), { start: 100, end: 999 });
  assert.deepEqual(parseRange("bytes=900-5000", 1000), { start: 900, end: 999 });
  assert.deepEqual(parseRange("bytes=-200", 1000), { start: 800, end: 999 });
  assert.deepEqual(parseRange("bytes=-5000", 1000), { start: 0, end: 999 });
  assert.equal(parseRange("bytes=1000-", 1000), "unsatisfiable");
  assert.equal(parseRange("bytes=-0", 1000), "unsatisfiable");
  // نامعتبر یا چندبازه‌ای: کل فایل
  assert.equal(parseRange("bytes=5-2", 1000), null);
  assert.equal(parseRange("bytes=0-1,5-9", 1000), null);
  assert.equal(parseRange("items=0-1", 1000), null);
  assert.equal(parseRange("bytes=-", 1000), null);
});

test("حالت ویدئو بدون فایل به تصویر یا شخصیت آماده برمی‌گردد", () => {
  const a = (over: Partial<AvatarSettings>) => toAvatarView({ ...DEFAULT_AVATAR, ...over });
  const full = a({ style: "video", imageId: 3, idleVideoId: 7, talkingVideoId: 8 });
  assert.equal(full.style, "video");
  assert.equal(full.idleVideo, "/api/avatar/7");
  assert.equal(full.talkingVideo, "/api/avatar/8");
  assert.equal(full.image, "/api/avatar/3");

  assert.equal(a({ style: "video", imageId: 3 }).style, "image");
  assert.equal(a({ style: "video" }).style, "builtin");
  // ویدئوی صحبت بدون ویدئوی حالت عادی معنی ندارد
  assert.equal(a({ style: "video", talkingVideoId: 8 }).talkingVideo, null);
  // تنظیمات قدیمی که فیلدهای ویدئو را ندارند
  const old = { ...DEFAULT_AVATAR, style: "image" as const, imageId: 2 } as Partial<AvatarSettings>;
  delete old.idleVideoId;
  delete old.talkingVideoId;
  const v = toAvatarView(old as AvatarSettings);
  assert.equal(v.style, "image");
  assert.equal(v.idleVideo, null);
});

test("چهره‌ی زنده فقط وقتی موتور تنظیم شده؛ وگرنه کلیپ، تصویر یا شخصیت آماده", () => {
  const a = (over: Partial<AvatarSettings>, liveEngine?: boolean) => toAvatarView({ ...DEFAULT_AVATAR, ...over }, { liveEngine });
  assert.equal(a({ style: "live" }, true).style, "live");
  assert.equal(a({ style: "live", idleVideoId: 7, imageId: 3 }, false).style, "video");
  assert.equal(a({ style: "live", imageId: 3 }).style, "image");
  assert.equal(a({ style: "live" }).style, "builtin");
  // کلیپ‌ها برای نمایش تا وصل شدن در دسترس می‌مانند
  assert.equal(a({ style: "live", idleVideoId: 7 }, true).idleVideo, "/api/avatar/7");
  // موتور فقط وقتی مهم است که حالت زنده انتخاب شده باشد
  assert.equal(a({ style: "video", idleVideoId: 7 }, true).style, "video");
});
