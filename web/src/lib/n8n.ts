// ارسال رویداد به n8n (پیامک، اعلان به فروشنده، تطبیق موجودی و ...)
// اگر N8N_WEBHOOK_BASE_URL تنظیم نشده باشد، کاری انجام نمی‌شود.

export async function notifyN8n(event: string, payload: unknown): Promise<boolean> {
  const base = process.env.N8N_WEBHOOK_BASE_URL?.trim();
  if (!base) return false;
  try {
    const res = await fetch(`${base.replace(/\/+$/, "")}/${event}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Webhook-Secret": process.env.N8N_WEBHOOK_SECRET ?? "",
      },
      body: JSON.stringify({ event, sentAt: new Date().toISOString(), ...((payload as object) ?? {}) }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) console.warn(`n8n webhook ${event} → HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    console.warn(`n8n webhook ${event} failed:`, e instanceof Error ? e.message : e);
    return false;
  }
}
