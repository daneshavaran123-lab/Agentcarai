import { llmStatus } from "@/lib/providers/llm";
import { voiceStatus } from "@/lib/voice";
import { toAvatarView } from "@/lib/avatar";
import { getAvatar, getShop } from "@/lib/settings";

export const dynamic = "force-dynamic";

/** وضعیت سرویس‌ها برای صفحه‌ی تماس (بدون اطلاعات محرمانه) */
export async function GET() {
  const v = voiceStatus();
  const llm = llmStatus();
  const [shop, avatar] = await Promise.all([getShop(), getAvatar()]);
  return Response.json({
    shopName: shop.name,
    stt: Boolean(v.stt),
    tts: Boolean(v.tts),
    demo: llm.provider === "mock",
    avatar: toAvatarView(avatar),
  });
}
