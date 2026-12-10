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

export const CHANNEL: Record<string, string> = { web: "سایت", phone: "تلفن" };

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

export const CALLBACK_STATUS: Record<string, string> = { open: "باز", done: "انجام‌شده" };

export const TONE: Record<string, string> = {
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
};
