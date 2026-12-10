import type { Metadata } from "next";
import { CallClient } from "@/components/call-client";
import { cleanSource } from "@/lib/labels";

export const metadata: Metadata = { title: "تماس با دستیار فروش" };

/**
 * صفحه‌ی عمومی تماس و گفت‌وگو.
 * ?source=instagram  محل آمدن مشتری (لینک بیو اینستاگرام، کد QR، پیامک و ...) برای گزارش پنل
 * ?mode=chat         گفت‌وگوی متنی گزینه‌ی اصلی باشد
 */
export default async function CallPage({ searchParams }: PageProps<"/call">) {
  const sp = await searchParams;
  return <CallClient source={cleanSource(sp.source)} preferChat={sp.mode === "chat"} />;
}
