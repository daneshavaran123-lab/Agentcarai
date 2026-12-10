import { startCall } from "@/lib/agent/run";
import { isInternalRequest } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { speak } from "@/lib/voice";

export const dynamic = "force-dynamic";

/** شروع تماس. تماس تلفنی (channel=phone با شماره‌ی تماس‌گیرنده) فقط با توکن داخلی */
export async function POST(req: Request) {
  const internal = isInternalRequest(req);
  if (!internal && !rateLimit(`start:${clientIp(req)}`, 20, 60 * 60 * 1000)) {
    return Response.json({ error: "تعداد تماس‌ها زیاد است؛ کمی بعد دوباره امتحان کنید" }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { channel?: string; callerNumber?: string; withAudio?: boolean };
  const channel = internal && body.channel === "phone" ? "phone" : "web";
  const { callId, greeting } = await startCall({
    channel,
    callerNumber: internal ? body.callerNumber ?? null : null,
  });
  const { audio } = body.withAudio === false ? { audio: null } : await speak(greeting);
  return Response.json({ callId, greeting, audio });
}
