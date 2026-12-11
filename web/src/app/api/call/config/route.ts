import { aiStatus } from "@/lib/ai-services";
import { toAvatarView } from "@/lib/avatar";
import { engineConfigured, iceServers } from "@/lib/live-avatar/engine";
import { getAvatar, getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** وضعیت سرویس‌ها برای صفحه‌ی تماس (بدون اطلاعات محرمانه) */
export async function GET() {
  let v, shop, avatar;
  try {
    [v, shop, avatar] = await Promise.all([aiStatus(), getShop(), getAvatar()]);
  } catch (e) {
    // معمولاً یعنی پایگاه داده وصل نیست؛ علت در /admin/status
    console.error("call config failed", e instanceof Error ? e.message : e);
    return Response.json({ error: "unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({
    shopName: shop.name,
    stt: Boolean(v.stt),
    tts: Boolean(v.tts),
    demo: v.llm.mock,
    avatar: toAvatarView(avatar, { liveEngine: engineConfigured() }),
    // فقط وقتی آواتار زنده انتخاب شده: STUN/TURN برای مرورگر (نشانی خود موتور هرگز)
    ...(avatar.style === "live" && engineConfigured() ? { liveIce: iceServers() } : {}),
  });
}
