import { q1 } from "@/lib/db";
import { callAvatar, sayLive, setCallSession } from "@/lib/live-avatar/calls";
import { EngineBusy, engineConfigured, engineInterrupt, engineIsSpeaking, engineOffer } from "@/lib/live-avatar/engine";
import { clientIp, rateLimitHourly } from "@/lib/ratelimit";
import { getAvatar } from "@/lib/settings";

export const dynamic = "force-dynamic";

type Body = { callId?: unknown; action?: unknown; sdp?: unknown; type?: unknown };

const ACTIONS = new Set(["offer", "say", "interrupt", "status", "drop"]);

/**
 * آواتار زنده‌ی یک تماس (مرورگر ← این مسیر ← موتور GPU). نشانی موتور هیچ‌وقت به مرورگر داده نمی‌شود.
 *   offer     { sdp, type } → پاسخ WebRTC موتور (ویدئو و صدا مستقیم از موتور به مرورگر می‌آید)
 *   say       آخرین پیام دستیار (خوش‌آمد) را با چهره بگوید
 *   interrupt قطع صحبت
 *   status    { speaking }
 *   drop      مرورگر نتوانست وصل شود؛ بقیه‌ی تماس با صدای معمولی
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Body;
  const callId = typeof body.callId === "string" ? body.callId : "";
  const action = typeof body.action === "string" ? body.action : "";
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return Response.json({ error: "callId نامعتبر" }, { status: 400 });
  if (!ACTIONS.has(action)) return Response.json({ error: "action نامعتبر" }, { status: 400 });
  if (!engineConfigured()) return Response.json({ error: "آواتار زنده راه‌اندازی نشده" }, { status: 404 });

  const call = await callAvatar(callId);
  if (!call) return Response.json({ error: "تماس پیدا نشد" }, { status: 404 });
  if (!call.active) return Response.json({ error: "تماس تمام شده" }, { status: 409 });

  if (action === "offer") {
    if (!rateLimitHourly(`avatar:${clientIp(req)}`, "RATE_LIMIT_AVATAR_PER_HOUR", 30)) {
      return Response.json({ error: "تعداد درخواست‌ها زیاد است" }, { status: 429 });
    }
    if ((await getAvatar()).style !== "live") return Response.json({ error: "آواتار زنده در پنل انتخاب نشده" }, { status: 409 });
    const sdp = typeof body.sdp === "string" ? body.sdp : "";
    const type = body.type === "offer" ? "offer" : "";
    if (!type || !sdp.startsWith("v=0") || sdp.length > 20_000) return Response.json({ error: "SDP نامعتبر" }, { status: 400 });
    try {
      const answer = await engineOffer(sdp, type);
      await setCallSession(callId, answer.sessionid);
      return Response.json({ sdp: answer.sdp, type: answer.type });
    } catch (e) {
      if (e instanceof EngineBusy) return Response.json({ error: "busy" }, { status: 503 });
      console.error("live avatar offer failed", e);
      return Response.json({ error: "موتور آواتار در دسترس نیست" }, { status: 502 });
    }
  }

  if (action === "drop") {
    if (call.session !== null) {
      await setCallSession(callId, null);
    }
    return Response.json({ ok: true });
  }

  if (call.session === null) return Response.json({ error: "آواتار زنده وصل نیست" }, { status: 409 });

  if (action === "say") {
    // متن از پایگاه داده می‌آید، نه از مرورگر: مرورگر نمی‌تواند چیزی به دهان دستیار بگذارد
    const last = await q1<{ content: string }>(
      "SELECT content FROM call_messages WHERE call_id = $1 AND role = 'assistant' ORDER BY id DESC LIMIT 1",
      [callId],
    );
    if (!last?.content) return Response.json({ error: "پیامی برای گفتن نیست" }, { status: 409 });
    const ok = await sayLive(callId, last.content);
    return ok ? Response.json({ ok: true }) : Response.json({ error: "موتور آواتار جواب نداد" }, { status: 502 });
  }

  try {
    if (action === "interrupt") {
      await engineInterrupt(call.session);
      return Response.json({ ok: true });
    }
    if (action === "status") {
      return Response.json({ speaking: await engineIsSpeaking(call.session) });
    }
  } catch (e) {
    console.error(`live avatar ${action} failed`, e);
    return Response.json({ error: "موتور آواتار جواب نداد" }, { status: 502 });
  }
  return Response.json({ error: "action نامعتبر" }, { status: 400 });
}
