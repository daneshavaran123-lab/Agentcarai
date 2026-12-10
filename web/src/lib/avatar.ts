// تبدیل تنظیمات آواتار به چیزی که مرورگر لازم دارد (بدون اطلاعات داخلی)
import type { AvatarSettings } from "./settings";

export type AvatarView = {
  enabled: boolean;
  style: "builtin" | "image";
  name: string;
  character: "female" | "male";
  color: string;
  image: string | null;
  talkingImage: string | null;
};

export const AVATAR_MIME = ["image/png", "image/jpeg", "image/webp"] as const;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

export function toAvatarView(a: AvatarSettings): AvatarView {
  const image = a.imageId ? `/api/avatar/${a.imageId}` : null;
  return {
    enabled: a.enabled,
    // اگر حالت «تصویر» انتخاب شده ولی تصویری بارگذاری نشده، شخصیت آماده نشان داده می‌شود
    style: a.style === "image" && image ? "image" : "builtin",
    name: a.name,
    character: a.character === "male" ? "male" : "female",
    color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : "#1d4ed8",
    image,
    talkingImage: image && a.talkingImageId ? `/api/avatar/${a.talkingImageId}` : null,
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
