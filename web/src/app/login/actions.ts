"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkPassword, createSessionToken, SESSION_COOKIE, SESSION_MAX_AGE } from "@/lib/session";
import { rateLimit } from "@/lib/ratelimit";

export async function login(_prev: { error: string }, formData: FormData): Promise<{ error: string }> {
  if (!process.env.ADMIN_PASSWORD) return { error: "رمز مدیر (ADMIN_PASSWORD) در تنظیمات سرور تعریف نشده است." };
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`login:${ip}`, 10, 15 * 60 * 1000)) return { error: "تلاش زیاد؛ ۱۵ دقیقه‌ی دیگر امتحان کنید." };
  if (!checkPassword(String(formData.get("password") ?? ""))) return { error: "رمز اشتباه است." };
  (await cookies()).set(SESSION_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE === "true",
    maxAge: SESSION_MAX_AGE,
    path: "/",
  });
  const next = String(formData.get("next") ?? "");
  redirect(next.startsWith("/admin") ? next : "/admin");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
