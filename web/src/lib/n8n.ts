// ارسال رویداد به n8n (پیامک، اعلان به فروشنده، تطبیق موجودی و ...)
// اگر N8N_WEBHOOK_BASE_URL تنظیم نشده باشد، کاری انجام نمی‌شود.

// اگر n8n تازه روشن شده (وبهوک هنوز ثبت نشده: 404) یا موقتاً در دسترس نیست، دوباره در پس‌زمینه تلاش می‌شود
const RETRY_DELAYS_MS = [3_000, 15_000, 60_000];
const RETRY_STATUS = new Set([404, 502, 503, 504]);

type Attempt = { ok: boolean; retry: boolean; detail: string };

async function send(url: string, body: string): Promise<Attempt> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Webhook-Secret": process.env.N8N_WEBHOOK_SECRET ?? "" },
      body,
      signal: AbortSignal.timeout(8000),
    });
    return { ok: res.ok, retry: RETRY_STATUS.has(res.status), detail: `HTTP ${res.status}` };
  } catch (e) {
    // پایان مهلت را تکرار نمی‌کنیم: شاید n8n رویداد را گرفته باشد و پیامک تکراری برود
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { ok: false, retry: !timeout, detail: e instanceof Error ? e.message : String(e) };
  }
}

export async function notifyN8n(event: string, payload: unknown): Promise<boolean> {
  const base = process.env.N8N_WEBHOOK_BASE_URL?.trim();
  if (!base) return false;
  const url = `${base.replace(/\/+$/, "")}/${event}`;
  const body = JSON.stringify({ event, sentAt: new Date().toISOString(), ...((payload as object) ?? {}) });

  const first = await send(url, body);
  if (first.ok) return true;
  console.warn(`n8n webhook ${event} → ${first.detail}`);
  if (first.retry) {
    void (async () => {
      for (const delay of RETRY_DELAYS_MS) {
        await new Promise((r) => setTimeout(r, delay));
        const again = await send(url, body);
        if (again.ok) {
          console.info(`n8n webhook ${event} delivered after retry`);
          return;
        }
        console.warn(`n8n webhook ${event} retry → ${again.detail}`);
        if (!again.retry) return;
      }
    })();
  }
  return false;
}
