import type { Metadata } from "next";
import { CallClient } from "@/components/call-client";

export const metadata: Metadata = { title: "گفت‌وگو با دستیار فروش", robots: { index: false } };

/** نسخه‌ی جمع‌وجور صفحه‌ی تماس برای قرار گرفتن داخل سایت نمایشگاه (public/widget.js) */
export default function EmbedPage() {
  return <CallClient variant="embed" />;
}
