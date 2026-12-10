import { recordTtsTiming, runTurn } from "@/lib/agent/run";
import { isInternalRequest } from "@/lib/auth";
import { clientIp, rateLimitHourly } from "@/lib/ratelimit";
import { listen, speak } from "@/lib/voice";

export const dynamic = "force-dynamic";

const NOT_HEARD = "ببخشید، صداتون رو واضح نشنیدم. میشه دوباره بفرمایید؟";

/**
 * یک نوبت مکالمه.
 * - multipart/form-data: callId + audio (فایل WAV) یا text
 * - application/json: { callId, text }
 */
export async function POST(req: Request) {
  const internal = isInternalRequest(req);
  if (!internal && !rateLimitHourly(`turn:${clientIp(req)}`, "RATE_LIMIT_TURNS_PER_HOUR", 300)) {
    return Response.json({ error: "تعداد درخواست‌ها زیاد است" }, { status: 429 });
  }

  let callId = "";
  let text = "";
  let audioFile: File | null = null;
  let withAudio = true;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData();
    callId = String(form.get("callId") ?? "");
    text = String(form.get("text") ?? "");
    withAudio = form.get("withAudio") !== "false";
    const a = form.get("audio");
    if (a instanceof File && a.size > 0) audioFile = a;
  } else {
    const body = (await req.json().catch(() => ({}))) as { callId?: string; text?: string; withAudio?: boolean };
    callId = body.callId ?? "";
    text = body.text ?? "";
    withAudio = body.withAudio !== false;
  }
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return Response.json({ error: "callId نامعتبر" }, { status: 400 });

  const timings: { stt_ms?: number; llm_ms?: number; tts_ms?: number } = {};
  if (audioFile) {
    if (audioFile.size > 5 * 1024 * 1024) return Response.json({ error: "فایل صوتی خیلی بزرگ است" }, { status: 413 });
    try {
      const heard = await listen(Buffer.from(await audioFile.arrayBuffer()), audioFile.type || "audio/wav", audioFile.name);
      text = heard.text;
      timings.stt_ms = heard.ms;
    } catch (e) {
      console.error("STT failed", e);
      text = "";
    }
    if (!text.trim()) {
      const { audio } = withAudio ? await speak(NOT_HEARD) : { audio: null };
      return Response.json({ userText: "", reply: NOT_HEARD, endCall: false, audio, timings });
    }
  }
  text = text.trim().slice(0, 1000);
  if (!text) return Response.json({ error: "متن یا صدا لازم است" }, { status: 400 });

  try {
    const { reply, endCall, userText } = await runTurn(callId, text, timings);
    const { audio, ms } = withAudio ? await speak(reply) : { audio: null, ms: 0 };
    if (ms) {
      timings.tts_ms = ms;
      await recordTtsTiming(callId, ms);
    }
    return Response.json({ userText, reply, endCall, audio, timings });
  } catch (e) {
    console.error("turn failed", e);
    return Response.json({ error: e instanceof Error ? e.message : "خطا" }, { status: 500 });
  }
}
