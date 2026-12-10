import type { Metadata } from "next";
import { CallClient } from "@/components/call-client";
import { cleanSource } from "@/lib/labels";

export const metadata: Metadata = { title: "گفت‌وگو با دستیار فروش", robots: { index: false } };

/**
 * نسخه‌ی جمع‌وجور صفحه‌ی تماس برای قرار گرفتن داخل سایت نمایشگاه (public/widget.js)
 * یا WebView اپلیکیشن (‎/embed?source=app‎). پارامترها مثل صفحه‌ی ‎/call‎.
 */
export default async function EmbedPage({ searchParams }: PageProps<"/embed">) {
  const sp = await searchParams;
  return <CallClient variant="embed" source={cleanSource(sp.source)} preferChat={sp.mode === "chat"} />;
}
