import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, verifySessionToken } from "./session";

export async function isAdmin(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return verifySessionToken(token);
}

/** در صفحه‌ها و اکشن‌های مدیریت: اگر وارد نشده باشد به صفحه‌ی ورود می‌رود */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/login");
}

/** در API: اگر مدیر نیست پاسخ 401 برمی‌گرداند */
export async function adminOr401(): Promise<Response | null> {
  if (await isAdmin()) return null;
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** برای پل تلفن با هدر X-Internal-Token */
export function isInternalRequest(req: Request): boolean {
  const token = process.env.INTERNAL_API_TOKEN;
  return Boolean(token) && safeEqual(req.headers.get("x-internal-token") ?? "", token!);
}

/** برای n8n با هدر X-Webhook-Secret (همان N8N_WEBHOOK_SECRET) */
export function n8nOr401(req: Request): Response | null {
  const secret = process.env.N8N_WEBHOOK_SECRET;
  if (secret && safeEqual(req.headers.get("x-webhook-secret") ?? "", secret)) return null;
  return Response.json({ error: "unauthorized" }, { status: 401 });
}
