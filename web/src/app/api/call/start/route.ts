import { startCall } from "@/lib/agent/run";
import { isInternalRequest } from "@/lib/auth";
import { cleanSource } from "@/lib/labels";
import { clientIp, rateLimitHourly } from "@/lib/ratelimit";
import { speak } from "@/lib/voice";

export const dynamic = "force-dynamic";

/**
 * شروع تماس یا گفت‌وگو.
 * بدنه: { withAudio?, source?, mode?: "voice" | "chat" }
 * - mode=chat: گفت‌وگوی متنی (بدون میکروفون و صدا)، مثلاً داخل مرورگر اینستاگرام یا اپلیکیشن
 * - source: محل آمدن مشتری (website / instagram / app / ...) برای گزارش پنل
 * تماس تلفنی (channel=phone با شماره‌ی تماس‌گیرنده) فقط با توکن داخلی
 */
export async function POST(req: Request) {
  const internal = isInternalRequest(req);
  if (!internal && !rateLimitHourly(`start:${clientIp(req)}`, "RATE_LIMIT_STARTS_PER_HOUR", 30)) {
    return Response.json({ error: "تعداد تماس‌ها زیاد است؛ کمی بعد دوباره امتحان کنید" }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    channel?: string;
    callerNumber?: string;
    withAudio?: boolean;
    source?: string;
    mode?: string;
  };
  const channel = internal && body.channel === "phone" ? "phone" : body.mode === "chat" ? "chat" : "web";
  const { callId, greeting } = await startCall({
    channel,
    callerNumber: internal ? body.callerNumber ?? null : null,
    source: cleanSource(body.source),
  });
  const withAudio = channel !== "chat" && body.withAudio !== false;
  const { audio } = withAudio ? await speak(greeting) : { audio: null };
  return Response.json({ callId, greeting, audio });
}
