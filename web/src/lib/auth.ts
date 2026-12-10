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

/** برای سرویس‌های داخلی (درگاه تلفن، n8n) با هدر X-Internal-Token */
export function isInternalRequest(req: Request): boolean {
  const token = process.env.INTERNAL_API_TOKEN;
  return Boolean(token) && req.headers.get("x-internal-token") === token;
}
