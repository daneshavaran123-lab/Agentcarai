import { aiStatus } from "@/lib/ai-services";
import { toAvatarView } from "@/lib/avatar";
import { getAvatar, getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** وضعیت سرویس‌ها برای صفحه‌ی تماس (بدون اطلاعات محرمانه) */
export async function GET() {
  const [v, shop, avatar] = await Promise.all([aiStatus(), getShop(), getAvatar()]);
  return Response.json({
    shopName: shop.name,
    stt: Boolean(v.stt),
    tts: Boolean(v.tts),
    demo: v.llm.mock,
    avatar: toAvatarView(avatar),
  });
}
