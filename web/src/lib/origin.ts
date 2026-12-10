import { headers } from "next/headers";

/** نشانی عمومی برنامه برای لینک‌ها و کد ابزارک (پشت پراکسی لیارا: x-forwarded-*)؛ PUBLIC_APP_URL مقدم است */
export async function publicOrigin(): Promise<string> {
  const fixed = process.env.PUBLIC_APP_URL?.replace(/\/+$/, "");
  if (fixed) return fixed;
  const h = await headers();
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || "http";
  const host = h.get("x-forwarded-host")?.split(",")[0]?.trim() || h.get("host") || "localhost:3000";
  return `${proto}://${host}`;
}
