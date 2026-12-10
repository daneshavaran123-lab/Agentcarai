import { channelApiEnabled, channelAuthorized, cleanExternalUser, endChannelConversation, handleChannelMessage } from "@/lib/channels";
import { cleanSource } from "@/lib/labels";
import { rateLimitHourly } from "@/lib/ratelimit";
import { listen } from "@/lib/voice";
import type { TurnInput } from "@/lib/agent/run";

export const dynamic = "force-dynamic";

const TOO_MANY = "تعداد پیام‌ها زیاد است؛ لطفاً کمی بعد دوباره پیام بدهید یا با نمایشگاه تماس بگیرید.";
const NOT_HEARD = "ببخشید، پیام صوتی‌تون واضح نبود. میشه دوباره بفرستید یا بنویسید؟";

/**
 * API پیام برای دایرکت اینستاگرام، ربات‌های بله و تلگرام، اپلیکیشن و n8n (سرور به سرور).
 * هدر: Authorization: Bearer <CHANNEL_API_KEY>
 *
 * application/json:
 *   { "source": "instagram", "user": "<شناسه‌ی کاربر>", "text": "سلام، ۲۰۶ دارید؟", "name"?: "علی", "phone"?: "0912…" }
 *   { "source": "instagram", "user": "…", "end": true }   ← بستن گفت‌وگوی باز
 * multipart/form-data: همان فیلدها + audio (پیام صوتی؛ قالب به سرویس گفتار به متن بستگی دارد)
 *
 * پاسخ: { conversationId, started, greeting, userText, reply, ended }
 */
export async function POST(req: Request) {
  if (!channelApiEnabled()) {
    return Response.json({ error: "API پیام فعال نیست؛ CHANNEL_API_KEY را روی سرور تنظیم کنید" }, { status: 503 });
  }
  if (!channelAuthorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });

  let fields: Record<string, unknown> = {};
  let audio: File | null = null;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return Response.json({ error: "فرم نامعتبر" }, { status: 400 });
    for (const k of ["source", "user", "text", "name", "phone", "end"]) {
      const v = form.get(k);
      if (typeof v === "string") fields[k] = v;
    }
    const a = form.get("audio");
    if (a instanceof File && a.size > 0) audio = a;
  } else {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "JSON نامعتبر" }, { status: 400 });
    fields = body as Record<string, unknown>;
  }

  const source = cleanSource(fields.source);
  if (!source) return Response.json({ error: "source لازم است: فقط حروف کوچک انگلیسی، عدد، - و _ (مثلاً instagram)" }, { status: 400 });
  const user = cleanExternalUser(fields.user);
  if (!user) return Response.json({ error: "user (شناسه‌ی کاربر در سرویس بیرونی) لازم است" }, { status: 400 });

  if (fields.end === true || fields.end === "true") {
    return Response.json({ ended: await endChannelConversation(source, user) });
  }

  if (!rateLimitHourly(`msg:${source}:${user}`, "RATE_LIMIT_MESSAGES_PER_HOUR", 60)) {
    return Response.json({ error: "rate_limited", reply: TOO_MANY }, { status: 429 });
  }

  let text = typeof fields.text === "string" ? fields.text : "";
  const input: TurnInput = {};
  if (audio) {
    if (audio.size > 10 * 1024 * 1024) return Response.json({ error: "فایل صوتی خیلی بزرگ است (حداکثر ۱۰ مگابایت)" }, { status: 413 });
    try {
      const data = Buffer.from(await audio.arrayBuffer());
      const mime = audio.type || "audio/ogg";
      input.audio = { data, mime };
      const heard = await listen(data, mime, audio.name || "voice.ogg");
      input.stt = heard.detail;
      text = [text.trim(), heard.text.trim()].filter(Boolean).join(" ");
    } catch (e) {
      console.error("channel STT failed", e);
    }
    if (!text.trim()) return Response.json({ userText: "", reply: NOT_HEARD, ended: false, notHeard: true });
  }
  text = text.trim().slice(0, 1000);
  if (!text) return Response.json({ error: "text یا audio لازم است" }, { status: 400 });

  try {
    const res = await handleChannelMessage({
      source,
      user,
      text,
      name: typeof fields.name === "string" ? fields.name : null,
      phone: typeof fields.phone === "string" ? fields.phone : null,
      input,
    });
    return Response.json(res);
  } catch (e) {
    console.error("channel message failed", e);
    return Response.json({ error: "خطا در پردازش پیام" }, { status: 500 });
  }
}
