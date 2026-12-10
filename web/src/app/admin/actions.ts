"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { DEFAULT_AGENT, getAvatar, setSetting, type AgentSettings, type AvatarSettings, type ShopSettings } from "@/lib/settings";
import { WEEKDAY_KEYS, tehranParts, tehranToDate } from "@/lib/calendar";
import { FOLLOWUP_KIND, STAGE_KEYS } from "@/lib/labels";
import { parseNumber } from "@/lib/inventory";
import { parseScenarios, saveScenarioText } from "@/lib/sales-test";
import { normalizePhone, toEnDigits } from "@/lib/persian";
import { CAR_VOCAB_KEY, invalidateCarVocab } from "@/lib/cars/names";
import { parseCustomVocab } from "@/lib/cars/vocab";

const TABLES = {
  appointment: { table: "appointments", statuses: ["scheduled", "confirmed", "done", "cancelled", "no_show"], path: "/admin/appointments" },
  lead: { table: "car_requests", statuses: ["open", "matched", "contacted", "closed"], path: "/admin/leads" },
  sell: { table: "sell_requests", statuses: ["new", "contacted", "inspected", "bought", "rejected"], path: "/admin/sell" },
  callback: { table: "callback_requests", statuses: ["open", "done"], path: "/admin/callbacks" },
  car: { table: "cars", statuses: ["available", "reserved", "sold", "hidden"], path: "/admin/inventory" },
  stage: { table: "customers", statuses: STAGE_KEYS, path: "/admin/pipeline" },
} as const;

/** تغییر وضعیت یک ردیف (وقت، درخواست، خودرو ...) */
export async function setStatus(formData: FormData) {
  await requireAdmin();
  const kind = String(formData.get("kind")) as keyof typeof TABLES;
  const cfg = TABLES[kind];
  const id = Number(formData.get("id"));
  const status = String(formData.get("status"));
  if (!cfg || !Number.isInteger(id) || !(cfg.statuses as readonly string[]).includes(status)) return;
  if (kind === "stage") {
    await q("UPDATE customers SET stage = $2, stage_updated_at = now() WHERE id = $1", [id, status]);
    revalidatePath(cfg.path);
    revalidatePath(`/admin/customers/${id}`);
    revalidatePath("/admin");
    return;
  }
  const extra = kind === "callback" ? ", handled_at = CASE WHEN $2 = 'done' THEN now() ELSE NULL END" : kind === "lead" || kind === "car" ? ", updated_at = now()" : "";
  await q(`UPDATE ${cfg.table} SET status = $2${extra} WHERE id = $1`, [id, status]);
  // مرحله‌ی فروش مشتری خودکار جلو می‌رود
  if (kind === "appointment" && status === "done") {
    await q(
      `UPDATE customers SET stage = 'visited', stage_updated_at = now()
        WHERE id = (SELECT customer_id FROM appointments WHERE id = $1) AND stage IN ('new', 'contacted', 'visit_booked')`,
      [id],
    );
  }
  if ((kind === "callback" && status === "done") || (kind === "lead" && status === "contacted")) {
    const table = kind === "callback" ? "callback_requests" : "car_requests";
    await q(
      `UPDATE customers SET stage = 'contacted', stage_updated_at = now()
        WHERE id = (SELECT customer_id FROM ${table} WHERE id = $1) AND stage = 'new'`,
      [id],
    );
  }
  revalidatePath(cfg.path);
  revalidatePath("/admin/pipeline");
  revalidatePath("/admin");
}

/** تاریخ پیگیری بعدی از گزینه‌ی فرم: «1» فردا، «7» هفته‌ی بعد، «none» بدون پیگیری، «keep» بدون تغییر */
function followupDate(v: string): Date | null | undefined {
  if (!v || v === "keep") return undefined;
  if (v === "none") return null;
  const days = Number(v);
  if (!Number.isInteger(days) || days < 0 || days > 90) return undefined;
  const { isoDate } = tehranParts(new Date(Date.now() + days * 86400000));
  return tehranToDate(isoDate, days === 0 ? tehranParts(new Date(Date.now() + 2 * 3600000)).time : "10:00");
}

/** پرونده‌ی فروش مشتری: مرحله، فروشنده، پیگیری بعدی، نتیجه‌ی مذاکره */
export async function saveDeal(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return;
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const stage = STAGE_KEYS.includes(get("stage")) ? get("stage") : null;
  const next = followupDate(get("next"));
  const price = get("deal_price") ? parseNumber(get("deal_price")) : null;
  await q(
    `UPDATE customers SET
       stage = COALESCE($2, stage),
       stage_updated_at = CASE WHEN $2 IS NOT NULL AND $2 <> stage THEN now() ELSE stage_updated_at END,
       assigned_to = NULLIF($3, ''), deal_car = NULLIF($4, ''), deal_price = $5, lost_reason = NULLIF($6, ''),
       next_followup_at = CASE WHEN $7 THEN $8::timestamptz ELSE next_followup_at END
     WHERE id = $1`,
    [id, stage, get("assigned_to"), get("deal_car"), price, get("lost_reason"), next !== undefined, next ?? null],
  );
  revalidatePath(`/admin/customers/${id}`);
  revalidatePath("/admin/pipeline");
  revalidatePath("/admin");
}

/** ثبت یک پیگیری (تماس، پیام، بازدید ...) و تاریخ پیگیری بعدی */
export async function addFollowup(formData: FormData) {
  await requireAdmin();
  const id = Number(formData.get("id"));
  if (!Number.isInteger(id)) return;
  const get = (k: string) => String(formData.get(k) ?? "").trim();
  const kind = Object.keys(FOLLOWUP_KIND).includes(get("kind")) ? get("kind") : "call";
  if (!get("note") && !get("result")) return;
  await q("INSERT INTO followups (customer_id, kind, note, result, created_by) VALUES ($1, $2, NULLIF($3, ''), NULLIF($4, ''), NULLIF($5, ''))", [
    id,
    kind,
    get("note").slice(0, 2000),
    get("result").slice(0, 500),
    get("created_by").slice(0, 60),
  ]);
  const next = followupDate(get("next"));
  await q(
    `UPDATE customers SET last_contact_at = now(),
       stage = CASE WHEN stage = 'new' AND $2 <> 'note' THEN 'contacted' ELSE stage END,
       stage_updated_at = CASE WHEN stage = 'new' AND $2 <> 'note' THEN now() ELSE stage_updated_at END,
       next_followup_at = CASE WHEN $3 THEN $4::timestamptz ELSE next_followup_at END
     WHERE id = $1`,
    [id, kind, next !== undefined, next ?? null],
  );
  revalidatePath(`/admin/customers/${id}`);
  revalidatePath("/admin/pipeline");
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
  // تصویرها و ویدئوهای آواتار جدا (API بارگذاری) ذخیره می‌شوند و اینجا دست نمی‌خورند
  const current = await getAvatar();
  const color = get("avatarColor");
  const avatar: AvatarSettings = {
    ...current,
    enabled: get("avatarEnabled") === "on",
    style: get("avatarStyle") === "video" ? "video" : get("avatarStyle") === "image" ? "image" : "builtin",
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

/** متن سناریوهای آزمون فروش */
export async function saveSalesTests(_prev: { message: string }, formData: FormData): Promise<{ message: string }> {
  await requireAdmin();
  const text = String(formData.get("text") ?? "").replace(/\r\n/g, "\n");
  const n = parseScenarios(text).length;
  if (!n) return { message: "هیچ سناریویی پیدا نشد؛ هر سناریو با «## عنوان» شروع شود و دست‌کم یک خط «مشتری: ...» داشته باشد." };
  await saveScenarioText(text);
  revalidatePath("/admin/sales-test");
  return { message: `ذخیره شد؛ ${n.toLocaleString("fa-IR")} سناریو` };
}
