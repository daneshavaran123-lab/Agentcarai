// تبدیل تنظیمات آواتار به چیزی که مرورگر لازم دارد (بدون اطلاعات داخلی)
import type { AvatarSettings } from "./settings";

export type AvatarView = {
  enabled: boolean;
  /** live = موتور آواتار زنده؛ تا وصل شود (یا اگر نشد) کلیپ، تصویر یا شخصیت آماده دیده می‌شود */
  style: "builtin" | "image" | "video" | "live";
  name: string;
  character: "female" | "male";
  color: string;
  image: string | null;
  talkingImage: string | null;
  idleVideo: string | null;
  talkingVideo: string | null;
};

export const AVATAR_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_VIDEO_MIME = ["video/mp4", "video/webm"] as const;
// کمتر از سقف ۱۰ مگابایتی بدنه‌ی درخواست در proxy.ts (فرم چندبخشی کمی سربار دارد)
export const AVATAR_VIDEO_MAX_BYTES = 8 * 1024 * 1024;

const assetUrl = (id: number | null | undefined) => (id ? `/api/avatar/${id}` : null);

/** opts.liveEngine: موتور آواتار زنده روی سرور تنظیم شده (فقط سمت سرور معلوم است) */
export function toAvatarView(a: AvatarSettings, opts: { liveEngine?: boolean } = {}): AvatarView {
  const image = assetUrl(a.imageId);
  const idleVideo = assetUrl(a.idleVideoId);
  // حالت انتخاب‌شده اگر فایلش نیست، به حالت ساده‌تر برمی‌گردد: زنده ← ویدئو ← تصویر ← شخصیت آماده
  const fallback = idleVideo ? "video" : image ? "image" : "builtin";
  const style =
    a.style === "live"
      ? opts.liveEngine
        ? "live"
        : fallback
      : a.style === "video" && idleVideo
        ? "video"
        : (a.style === "image" || a.style === "video") && image
          ? "image"
          : "builtin";
  return {
    enabled: a.enabled,
    style,
    name: a.name,
    character: a.character === "male" ? "male" : "female",
    color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#1d4ed8",
    image,
    talkingImage: image ? assetUrl(a.talkingImageId) : null,
    idleVideo,
    talkingVideo: idleVideo ? assetUrl(a.talkingVideoId) : null,
  };
}

/** نوع واقعی فایل از روی چند بایت اول (به پسوند و هدر مرورگر اعتماد نمی‌کنیم) */
export function sniffImage(buf: Uint8Array): (typeof AVATAR_MIME)[number] | null {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length > 12 &&
    String.fromCharCode(...buf.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...buf.subarray(8, 12)) === "WEBP"
  )
    return "image/webp";
  return null;
}

/**
 * ویدئوی MP4 یا WebM.
 * MOV آیفون (برند «qt») رد می‌شود چون بیشتر مرورگرهای اندروید و ویندوز پخشش نمی‌کنند.
 */
export function sniffVideo(buf: Uint8Array): (typeof AVATAR_VIDEO_MIME)[number] | null {
  if (buf.length > 12 && String.fromCharCode(...buf.subarray(4, 8)) === "ftyp") {
    return String.fromCharCode(...buf.subarray(8, 10)) === "qt" ? null : "video/mp4";
  }
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return "video/webm";
  return null;
}

/**
 * هدر Range برای پخش ویدئو (سافاری آیفون بدون آن ویدئو را پخش نمی‌کند).
 * null = کل فایل (هدر نبود، چندبازه‌ای بود یا نامعتبر بود؛ طبق RFC 9110 نادیده گرفته می‌شود)
 * "unsatisfiable" = بازه بیرون از فایل است (پاسخ 416)
 */
export function parseRange(header: string | null, size: number): { start: number; end: number } | "unsatisfiable" | null {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === "" && m[2] === "")) return null;
  if (m[1] === "") {
    // «آخرین n بایت»
    const n = Number(m[2]);
    if (n === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  if (m[2] !== "" && Number(m[2]) < start) return null;
  if (start >= size) return "unsatisfiable";
  const end = m[2] === "" ? size - 1 : Math.min(Number(m[2]), size - 1);
  return { start, end };
}
