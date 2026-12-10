import { q, q1 } from "./db";
import type { WeekdayKey } from "./calendar";

export type ShopSettings = {
  name: string;
  city: string;
  address: string;
  phone: string;
  salesPhone: string; // موبایل فروشنده برای اعلان‌ها و درخواست تماس
  managerPhone: string; // موبایل مدیر برای گزارش روزانه
  hours: Record<WeekdayKey, string>; // «09:00-20:00» یا خالی برای تعطیل
  appointmentSlotMinutes: number;
  appointmentsPerSlot: number;
  installmentTerms: string;
  tradeIn: string;
  extraInfo: string;
};

export type AgentSettings = {
  greeting: string;
  extraInstructions: string;
};

export const DEFAULT_SHOP: ShopSettings = {
  name: "نمایشگاه خودرو داوودی",
  city: "مشهد",
  address: "",
  phone: "",
  salesPhone: "",
  managerPhone: "",
  hours: {
    sat: "09:00-20:00",
    sun: "09:00-20:00",
    mon: "09:00-20:00",
    tue: "09:00-20:00",
    wed: "09:00-20:00",
    thu: "09:00-14:00",
    fri: "",
  },
  appointmentSlotMinutes: 30,
  appointmentsPerSlot: 2,
  installmentTerms: "",
  tradeIn: "",
  extraInfo: "",
};

export const DEFAULT_AGENT: AgentSettings = {
  greeting: "سلام، وقتتون بخیر. {shop}، من {assistant} هستم. چطور می‌تونم کمکتون کنم؟",
  extraInstructions: "",
};

/** آواتار دستیار در صفحه‌ی تماس و ابزارک سایت */
export type AvatarSettings = {
  enabled: boolean;
  style: "builtin" | "image"; // builtin = شخصیت متحرک آماده · image = تصویر دلخواه
  name: string; // نام دستیار، مثلاً «سارا»؛ خالی = «دستیار هوشمند»
  character: "female" | "male";
  color: string; // رنگ لباس/تم
  imageId: number | null; // تصویر اصلی (دهان بسته)
  talkingImageId: number | null; // اختیاری: تصویر دهان باز برای حرکت لب
};

export const DEFAULT_AVATAR: AvatarSettings = {
  enabled: true,
  style: "builtin",
  name: "",
  character: "female",
  color: "#1d4ed8",
  imageId: null,
  talkingImageId: null,
};

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const row = await q1<{ value: T }>("SELECT value FROM settings WHERE key = $1", [key]);
  if (!row) return fallback;
  if (fallback && typeof fallback === "object" && !Array.isArray(fallback)) {
    return { ...fallback, ...(row.value as object) } as T;
  }
  return row.value;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  await q(
    `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, JSON.stringify(value)],
  );
}

export const getShop = () => getSetting<ShopSettings>("shop", DEFAULT_SHOP);
export const getAgentSettings = () => getSetting<AgentSettings>("agent", DEFAULT_AGENT);
export const getAvatar = () => getSetting<AvatarSettings>("avatar", DEFAULT_AVATAR);

/**
 * متن خوش‌آمد:
 *   {shop}      نام نمایشگاه
 *   {name}      نام دستیار (خالی = «دستیار هوشمند»)
 *   {assistant} «سارا، دستیار هوشمند نمایشگاه» یا اگر نامی نیست «دستیار هوشمند نمایشگاه»
 */
export function renderGreeting(template: string, shop: ShopSettings, avatar: AvatarSettings): string {
  const name = avatar.name.trim();
  return template
    .replaceAll("{shop}", shop.name)
    .replaceAll("{assistant}", name ? `${name}، دستیار هوشمند نمایشگاه` : "دستیار هوشمند نمایشگاه")
    .replaceAll("{name}", name || "دستیار هوشمند");
}
