// اتصال به موتور آواتار زنده روی سرور GPU (Mynah، یا LiveTalking که همین API را دارد)
//
//   AVATAR_ENGINE_URL      نشانی HTTP موتور، مثلاً http://10.0.0.5:8020 (بهتر است از اینترنت بسته باشد)
//   AVATAR_ENGINE_KEY      اختیاری: اگر جلوی موتور یک پراکسی با رمز گذاشته‌اید (Authorization: Bearer)
//   AVATAR_ENGINE_TTS_KEY  رمز نشانی صدای فارسی که موتور از برنامه می‌گیرد (دست‌کم ۲۴ نویسه)
//   AVATAR_ICE_SERVERS     اختیاری: سرورهای STUN/TURN برای مرورگر، JSON مثل [{"urls":"turn:…","username":"…","credential":"…"}]
//
// برنامه گوش و مغز است (گفتار به متن فارسی، مشاور فروش، کنترل دقت)؛ موتور فقط چهره و لب:
//   /offer          اتصال ویدئو (WebRTC، بدون trickle)
//   /human          گفتن یک متن با type=echo (صدا را از نشانی TTS همین برنامه می‌گیرد)
//   /interrupt_talk قطع صحبت (وقتی مشتری وسط حرف دستیار حرف می‌زند)
//   /is_speaking    آیا هنوز حرف می‌زند
// راهنما: docs/live-avatar.md

import { timingSafeEqual } from "node:crypto";

const base = () => (process.env.AVATAR_ENGINE_URL ?? "").trim().replace(/\/+$/, "");

export function engineConfigured(): boolean {
  return /^https?:\/\/[^\s/]+/i.test(base());
}

/** رمز نشانی صدا؛ کوتاه یا نامعتبر = خاموش */
export function engineTtsKey(): string | null {
  const k = (process.env.AVATAR_ENGINE_TTS_KEY ?? "").trim();
  return /^[A-Za-z0-9_-]{24,128}$/.test(k) ? k : null;
}

export function ttsKeyMatches(candidate: string): boolean {
  const key = engineTtsKey();
  if (!key) return false;
  const a = Buffer.from(candidate);
  const b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

/** سرورهای STUN/TURN برای مرورگر؛ نامعتبر = هیچ (موتور با IP عمومی بدون آن هم وصل می‌شود) */
export function iceServers(): IceServer[] {
  try {
    const raw = JSON.parse(process.env.AVATAR_ICE_SERVERS ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((s): s is IceServer => {
        if (!s || typeof s !== "object") return false;
        const urls = (s as IceServer).urls;
        const list = Array.isArray(urls) ? urls : [urls];
        return list.length > 0 && list.every((u) => typeof u === "string" && /^(stun|turn|turns):/i.test(u));
      })
      .slice(0, 5);
  } catch {
    return [];
  }
}

export class EngineBusy extends Error {
  constructor() {
    super("all avatars busy");
  }
}

async function post(path: string, body: unknown, timeoutMs: number): Promise<Response> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const key = (process.env.AVATAR_ENGINE_KEY ?? "").trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  return fetch(`${base()}${path}`, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
}

/**
 * پاسخ موتور: Mynah برای /human و مانند آن {code:0,data} می‌دهد و خطا را هم با HTTP 200 و code غیر صفر؛
 * /offer خام است. LiveTalking هم مشابه است.
 */
export function unwrapEngine(json: unknown): unknown {
  if (json && typeof json === "object" && "code" in json) {
    const j = json as { code: unknown; msg?: unknown; data?: unknown };
    if (j.code !== 0) throw new Error(typeof j.msg === "string" ? j.msg : `engine code ${String(j.code)}`);
    return j.data;
  }
  return json;
}

/** شناسه‌ی جلسه همان‌طور که موتور داده (Mynah رشته، LiveTalking عدد) ذخیره و برگردانده می‌شود */
export type EngineSession = string | number;
export const encodeSession = (s: EngineSession) => JSON.stringify(s);
export function decodeSession(raw: string | null | undefined): EngineSession | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return typeof v === "string" || typeof v === "number" ? v : null;
  } catch {
    return null;
  }
}

export async function engineOffer(sdp: string, type: string): Promise<{ sdp: string; type: string; sessionid: EngineSession }> {
  const res = await post("/offer", { sdp, type }, 20_000);
  if (res.status === 503) throw new EngineBusy();
  if (!res.ok) throw new Error(`engine /offer HTTP ${res.status}`);
  const data = unwrapEngine(await res.json()) as { sdp?: unknown; type?: unknown; sessionid?: unknown } | null;
  const sid = data?.sessionid;
  if (!data || typeof data.sdp !== "string" || !(typeof sid === "string" || typeof sid === "number") || sid === "") {
    throw new Error("engine /offer: پاسخ نامعتبر");
  }
  return { sdp: data.sdp, type: typeof data.type === "string" ? data.type : "answer", sessionid: sid };
}

async function call(path: string, body: unknown, timeoutMs: number): Promise<unknown> {
  const res = await post(path, body, timeoutMs);
  if (!res.ok) throw new Error(`engine ${path} HTTP ${res.status}`);
  return unwrapEngine(await res.json().catch(() => ({ code: 0, data: null })));
}

/** گفتن متن با چهره (متن همان است که برای TTS آماده شده) */
export async function engineSpeak(sessionid: EngineSession, text: string): Promise<void> {
  await call("/human", { sessionid, text, type: "echo", interrupt: true }, 10_000);
}

export async function engineInterrupt(sessionid: EngineSession): Promise<void> {
  await call("/interrupt_talk", { sessionid }, 5_000);
}

export async function engineIsSpeaking(sessionid: EngineSession): Promise<boolean> {
  return Boolean(await call("/is_speaking", { sessionid }, 4_000));
}

/** آزمایش اتصال از پنل: جلسه‌ی ساختگی باید «پیدا نشد» برگرداند، یعنی موتور هست و API همان است */
export async function engineProbe(): Promise<{ ok: boolean; ms: number; detail: string }> {
  const t0 = Date.now();
  try {
    const res = await post("/is_speaking", { sessionid: "probe-0" }, 5_000);
    const ms = Date.now() - t0;
    const json = (await res.json().catch(() => null)) as { code?: unknown; msg?: unknown } | null;
    if (res.ok && json && "code" in json) return { ok: true, ms, detail: typeof json.msg === "string" ? json.msg : `code ${String(json.code)}` };
    return { ok: false, ms, detail: `HTTP ${res.status}؛ پاسخ شبیه موتور آواتار نیست` };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, detail: e instanceof Error ? e.message : "خطا" };
  }
}
