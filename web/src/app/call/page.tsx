import type { Metadata } from "next";
import { CallClient } from "@/components/call-client";
import { cleanSource } from "@/lib/labels";
import { getShop } from "@/lib/settings";

/** عنوان و توضیح برای پیش‌نمایش لینک در دایرکت اینستاگرام، واتس‌اپ و پیام‌رسان‌ها */
export async function generateMetadata(): Promise<Metadata> {
  const shop = await getShop().catch(() => null);
  const name = shop?.name || "نمایشگاه خودرو";
  const title = `گفت‌وگو با مشاور فروش ${name}`;
  const description = "موجودی، قیمت، رزرو بازدید و تست‌درایو؛ گفت‌وگوی متنی یا صوتی، بدون ثبت‌نام";
  return { title, description, openGraph: { title, description, type: "website", locale: "fa_IR", siteName: name } };
}

/**
 * صفحه‌ی عمومی تماس و گفت‌وگو.
 * ?source=instagram  محل آمدن مشتری (لینک بیو اینستاگرام، کد QR، پیامک و ...) برای گزارش پنل
 * ?mode=chat         گفت‌وگوی متنی گزینه‌ی اصلی باشد
 */
export default async function CallPage({ searchParams }: PageProps<"/call">) {
  const sp = await searchParams;
  return <CallClient source={cleanSource(sp.source)} preferChat={sp.mode === "chat"} />;
}
