// برچسب‌های فارسی وضعیت‌ها

export const OUTCOME: Record<string, string> = {
  appointment: "وقت بازدید",
  lead: "درخواست خرید",
  sell_request: "فروش / معاوضه",
  callback: "درخواست تماس",
  info: "استعلام",
  no_interaction: "بدون مکالمه",
};

export const INTEREST: Record<string, string> = { hot: "داغ", warm: "گرم", cold: "سرد" };

export type Channel = "web" | "phone" | "chat";

export const CHANNEL: Record<string, string> = { web: "تماس صوتی اینترنتی", phone: "تلفن", chat: "گفت‌وگوی متنی" };

/** محل آمدن مشتری (پارامتر source در لینک، ابزارک یا API پیام) */
export const SOURCE: Record<string, string> = {
  website: "سایت",
  instagram: "اینستاگرام",
  ig_dm: "دایرکت اینستاگرام",
  ig_story: "استوری اینستاگرام",
  app: "اپلیکیشن",
  telegram: "تلگرام",
  bale: "بله",
  eitaa: "ایتا",
  rubika: "روبیکا",
  whatsapp: "واتس‌اپ",
  sms: "پیامک",
  qr: "کد QR",
  phone: "تلفن",
  test: "آزمون فروش",
};

export function sourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  // لینک‌های اینستاگرامی که نمایشگاه خودش می‌سازد (ig_bio، ig_reels، ...)
  return SOURCE[source] ?? (source.startsWith("ig_") ? `اینستاگرام (${source.slice(3)})` : source);
}

/** مثلاً «اینستاگرام · گفت‌وگوی متنی» یا «تلفن» */
export function channelLabel(channel: string, source?: string | null): string {
  const c = CHANNEL[channel] ?? channel;
  const s = sourceLabel(source);
  return s ? `${s} · ${c}` : c;
}

/** فقط حروف کوچک انگلیسی، عدد، - و _ (حداکثر ۲۴ نویسه)؛ بقیه نادیده گرفته می‌شود */
export function cleanSource(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  return /^[a-z0-9_-]{1,24}$/.test(s) ? s : null;
}

export const APPT_KIND: Record<string, string> = {
  visit: "بازدید",
  test_drive: "تست‌درایو",
  inspection: "کارشناسی خودروی مشتری",
};

export const APPT_STATUS: Record<string, string> = {
  scheduled: "ثبت‌شده",
  confirmed: "تأییدشده",
  done: "انجام‌شده",
  cancelled: "لغوشده",
  no_show: "نیامد",
};

export const CAR_STATUS: Record<string, string> = {
  available: "موجود",
  reserved: "رزرو",
  sold: "فروخته‌شده",
  hidden: "مخفی",
};

export const LEAD_STATUS: Record<string, string> = {
  open: "باز",
  matched: "خودروی مناسب رسید",
  contacted: "تماس گرفته شد",
  closed: "بسته",
};

export const SELL_STATUS: Record<string, string> = {
  new: "جدید",
  contacted: "تماس گرفته شد",
  inspected: "کارشناسی شد",
  bought: "خریداری شد",
  rejected: "رد شد",
};

export const SMS_KIND: Record<string, string> = {
  appointment_confirm: "تأیید وقت",
  appointment_reminder: "یادآوری وقت",
  salesperson_alert: "خبر به فروشنده",
  daily_report: "گزارش روزانه",
  inventory_match: "رسیدن خودرو",
};

export const SMS_STATUS: Record<string, string> = { sent: "ارسال شد", failed: "ناموفق", dry_run: "ارسال نشد (پیامک تنظیم نشده)" };

export const CALLBACK_STATUS: Record<string, string> = { open: "باز", done: "انجام‌شده" };

/** مرحله‌ی فروش هر مشتری (پیگیری فروش) */
export const STAGE: Record<string, string> = {
  new: "جدید",
  contacted: "تماس گرفته شد",
  visit_booked: "وقت بازدید دارد",
  visited: "بازدید کرد",
  negotiating: "در حال مذاکره",
  won: "خرید کرد",
  lost: "منصرف شد",
};
export const STAGE_KEYS = Object.keys(STAGE);
/** مرحله‌هایی که هنوز پیگیری لازم دارند */
export const OPEN_STAGES = ["new", "contacted", "visit_booked", "visited", "negotiating"];

export const FOLLOWUP_KIND: Record<string, string> = {
  call: "تماس تلفنی",
  message: "پیام (واتس‌اپ، دایرکت ...)",
  sms: "پیامک",
  visit: "بازدید حضوری",
  note: "یادداشت",
};

export const TONE: Record<string, string> = {
  contacted: "amber",
  visit_booked: "purple",
  visited: "blue",
  negotiating: "amber",
  won: "green",
  lost: "gray",
  hot: "red",
  warm: "amber",
  cold: "gray",
  appointment: "green",
  lead: "blue",
  sell_request: "purple",
  callback: "amber",
  info: "gray",
  no_interaction: "gray",
  available: "green",
  reserved: "amber",
  sold: "gray",
  hidden: "gray",
  open: "blue",
  matched: "green",
  new: "blue",
  scheduled: "blue",
  confirmed: "green",
  done: "gray",
  cancelled: "gray",
  no_show: "red",
  urgent: "red",
  sent: "green",
  failed: "red",
  dry_run: "gray",
};
