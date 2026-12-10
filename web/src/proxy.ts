import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "./lib/session";

/**
 * صفحه‌ی ابزارک (/embed) باید داخل سایت نمایشگاه قابل نمایش باشد؛ بقیه‌ی صفحه‌ها فقط در همین دامنه.
 * EMBED_ALLOWED_ORIGINS: دامنه‌های مجاز با فاصله، مثلاً «https://davoudi.ir https://www.davoudi.ir» (خالی = همه)
 */
function embedResponse() {
  const allowed = (process.env.EMBED_ALLOWED_ORIGINS ?? "")
    .split(/[\s,]+/)
    .filter((o) => /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(o));
  const res = NextResponse.next();
  res.headers.set("Content-Security-Policy", `frame-ancestors 'self' ${allowed.length ? allowed.join(" ") : "*"}`);
  return res;
}

// بررسی سریع ورود برای صفحه‌های مدیریت؛ بررسی اصلی در خود صفحه‌ها و APIها انجام می‌شود
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname === "/embed") return embedResponse();
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!verifySessionToken(token)) {
    if (request.nextUrl.pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*", "/api/admin/:path*", "/embed"],
};
