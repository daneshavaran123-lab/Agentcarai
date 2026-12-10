"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { DEFAULT_AGENT, getAvatar, setSetting, type AgentSettings, type AvatarSettings, type ShopSettings } from "@/lib/settings";
import { WEEKDAY_KEYS } from "@/lib/calendar";
import { normalizePhone, toEnDigits } from "@/lib/persian";
import { CAR_VOCAB_KEY, invalidateCarVocab } from "@/lib/cars/names";
import { parseCustomVocab } from "@/lib/cars/vocab";

const TABLES = {
  appointment: { table: "appointments", statuses: ["scheduled", "confirmed", "done", "cancelled", "no_show"], path: "/admin/appointments" },
  lead: { table: "car_requests", statuses: ["open", "matched", "contacted", "closed"], path: "/admin/leads" },
  sell: { table: "sell_requests", statuses: ["new", "contacted", "inspected", "bought", "rejected"], path: "/admin/sell" },
  callback: { table: "callback_requests", statuses: ["open", "done"], path: "/admin/callbacks" },
  car: { table: "cars", statuses: ["available", "reserved", "sold", "hidden"], path: "/admin/inventory" },
} as const;

/** تغییر وضعیت یک ردیف (وقت، درخواست، خودرو ...) */
export async function setStatus(formData: FormData) {
  await requireAdmin();
  const kind = String(formData.get("kind")) as keyof typeof TABLES;
  const cfg = TABLES[kind];
  const id = Number(formData.get("id"));
  const status = String(formData.get("status"));
  if (!cfg || !Number.isInteger(id) || !(cfg.statuses as readonly string[]).includes(status)) return;
  const extra = kind === "callback" ? ", handled_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END" : kind === "lead" || kind === "car" ? ", updated_at = now()" : "";
  await q(`UPDATE ${cfg.table} SET status = $2${extra} WHERE id = $1`, [id, status]);
  revalidatePath(cfg.path);
  revalidatePath("/admin");
}

export async function saveCustomerNotes(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return;
  await q("UPDATE customers SET name = NULLIF($2, ''), notes = NULLIF($3, '') WHERE id = $1", [
    id,
    String(formData.get("name") ?? "").trim(),
    String(formData.get("notes") ?? "").trim(),
  ]);
  revalidatePath(`/admin/customers/${id}`);
}

export async function saveSettings(_prev: { message: string }, formData: FormData): Promise<{ message: string }> {
  await requireAdmin();
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const phoneOrEmpty = (k: string) => (get(k) ? normalizePhone(get(k)) ?? "" : "");
  const hours = Object.fromEntries(
    WEEKDAY_KEYS.map((d) => {
      const open = toEnDigits(get(`open_${d}`));
      const close = toEnDigits(get(`close_${d}`));
      return [d, get(`closed_${d}`) === "on" || !open || !close ? "" : `${open}-${close}`];
    }),
  ) as ShopSettings["hours"];
  const shop: ShopSettings = {
    name: get("name") || "نمایشگاه خودرو",
    city: get("city"),
    address: get("address"),
    phone: get("phone"),
    salesPhone: phoneOrEmpty("salesPhone"),
    managerPhone: phoneOrEmpty("managerPhone"),
    hours,
    appointmentSlotMinutes: Math.max(10, Number(toEnDigits(get("appointmentSlotMinutes"))) || 30),
    appointmentsPerSlot: Math.max(1, Number(toEnDigits(get("appointmentsPerSlot"))) || 1),
    installmentTerms: get("installmentTerms"),
    tradeIn: get("tradeIn"),
    extraInfo: get("extraInfo"),
  };
  const agent: AgentSettings = {
    greeting: get("greeting") || DEFAULT_AGENT.greeting,
    extraInstructions: get("extraInstructions"),
  };
  // تصویرهای آواتار جدا (API بارگذاری) ذخیره می‌شوند و اینجا دست نمی‌خورند
  const current = await getAvatar();
  const color = get("avatarColor");
  const avatar: AvatarSettings = {
    ...current,
    enabled: get("avatarEnabled") === "on",
    style: get("avatarStyle") === "image" ? "image" : "builtin",
    name: get("avatarName").slice(0, 30),
    character: get("avatarCharacter") === "male" ? "male" : "female",
    color: /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : current.color,
  };
  await setSetting("shop", shop);
  await setSetting("agent", agent);
  await setSetting("avatar", avatar);
  revalidatePath("/admin/settings");
  return { message: "تنظیمات ذخیره شد." };
}

/** نام‌ها و تلفظ‌هایی که نمایشگاه برای خودروها نوشته (صفحه‌ی «نام خودروها») */
export async function saveCarVocab(_prev: { message: string }, formData: FormData): Promise<{ message: string }> {
  await requireAdmin();
  const text = String(formData.get("vocab") ?? "").replace(/\r\n/g, "\n").slice(0, 20000);
  const lines = parseCustomVocab(text);
  await setSetting(CAR_VOCAB_KEY, { text });
  invalidateCarVocab();
  revalidatePath("/admin/vocabulary");
  return { message: `ذخیره شد؛ ${lines.length.toLocaleString("fa-IR")} نام` };
}
