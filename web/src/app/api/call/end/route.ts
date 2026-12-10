import { endCall } from "@/lib/agent/run";

export const dynamic = "force-dynamic";

/** پایان تماس (از دکمه‌ی پایان یا navigator.sendBeacon هنگام بستن صفحه) */
export async function POST(req: Request) {
  const raw = await req.text();
  let callId = "";
  try {
    callId = JSON.parse(raw).callId ?? "";
  } catch {
    callId = raw.trim();
  }
  if (!/^[0-9a-f-]{36}$/i.test(callId)) return Response.json({ error: "callId نامعتبر" }, { status: 400 });
  const ok = await endCall(callId);
  return Response.json({ ok });
}
