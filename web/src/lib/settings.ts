import { q, q1 } from "./db";
import type { WeekdayKey } from "./calendar";

export type ShopSettings = {
  name: string;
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
  name: "نمایشگاه خودرو",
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
  greeting: "سلام، وقتتون بخیر. دستیار هوشمند {shop} هستم. چطور می‌تونم کمکتون کنم؟",
  extraInstructions: "",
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
