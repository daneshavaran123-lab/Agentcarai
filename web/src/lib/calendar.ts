// تاریخ و ساعت به وقت تهران و تقویم شمسی
// ایران از سال ۱۴۰۱ ساعت تابستانی ندارد؛ اختلاف ثابت +03:30 است.

export const TZ = "Asia/Tehran";
export const TEHRAN_OFFSET = "+03:30";

export type WeekdayKey = "sat" | "sun" | "mon" | "tue" | "wed" | "thu" | "fri";
export const WEEKDAY_KEYS: WeekdayKey[] = ["sat", "sun", "mon", "tue", "wed", "thu", "fri"];
export const WEEKDAY_FA: Record<WeekdayKey, string> = {
  sat: "شنبه",
  sun: "یکشنبه",
  mon: "دوشنبه",
  tue: "سه‌شنبه",
  wed: "چهارشنبه",
  thu: "پنجشنبه",
  fri: "جمعه",
};

const EN_TO_KEY: Record<string, WeekdayKey> = {
  Sat: "sat",
  Sun: "sun",
  Mon: "mon",
  Tue: "tue",
  Wed: "wed",
  Thu: "thu",
  Fri: "fri",
};

/** اجزای تاریخ میلادی و ساعت به وقت تهران */
export function tehranParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    isoDate: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
    weekday: EN_TO_KEY[get("weekday")] ?? "sat",
  };
}

/** سال شمسی فعلی به وقت تهران، مثلاً 1405 */
export function jalaliYearNow(date = new Date()): number {
  const y = new Intl.DateTimeFormat("en-US-u-ca-persian", { timeZone: TZ, year: "numeric" })
    .formatToParts(date)
    .find((p) => p.type === "year")?.value;
  const n = Number(y);
  return Number.isFinite(n) && n > 1300 ? n : date.getFullYear() - 621;
}

/** «پنجشنبه ۱۹ آذر ۱۴۰۵» */
export function jalaliDate(date: Date, withYear = true): string {
  // ترتیب خروجی Intl در نسخه‌های مختلف ICU فرق می‌کند؛ بخش‌ها را خودمان می‌چینیم
  const parts = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return [get("weekday"), get("day"), get("month"), withYear ? get("year") : ""].filter(Boolean).join(" ");
}

/** «۱۴۰۵/۰۹/۱۹ ۱۰:۳۰» */
export function jalaliDateTimeShort(date: Date | string | null | undefined): string {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(d)
    .replace(",", "");
}

/** تاریخ میلادی (YYYY-MM-DD) و ساعت (HH:mm) به وقت تهران را به Date تبدیل می‌کند */
export function tehranToDate(isoDate: string, time: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate) || !/^\d{1,2}:\d{2}$/.test(time)) return null;
  const [h, m] = time.split(":");
  const d = new Date(`${isoDate}T${h.padStart(2, "0")}:${m}:00${TEHRAN_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type UpcomingDay = { isoDate: string; weekday: WeekdayKey; label: string };

/** فهرست روزهای پیش رو از امروز (به وقت تهران) */
export function upcomingDays(count: number, from = new Date()): UpcomingDay[] {
  const days: UpcomingDay[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(from.getTime() + i * 86400000);
    const p = tehranParts(d);
    days.push({ isoDate: p.isoDate, weekday: p.weekday, label: jalaliDate(d) });
  }
  return days;
}

/** ساعت کاری «09:00-20:00» را به دقیقه تبدیل می‌کند؛ رشته‌ی خالی یعنی تعطیل */
export function parseHours(range: string | null | undefined): { open: number; close: number } | null {
  if (!range) return null;
  const m = range.match(/(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return { open: Number(m[1]) * 60 + Number(m[2]), close: Number(m[3]) * 60 + Number(m[4]) };
}

export function minutesToHHMM(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}
