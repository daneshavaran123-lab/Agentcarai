// گفت‌وگوی متنی از سرویس‌های بیرونی (دایرکت اینستاگرام، ربات بله و تلگرام، اپلیکیشن، n8n و ...)
// هر کاربر بیرونی (source + user) یک گفت‌وگوی باز دارد که با پیام‌های بعدی‌اش ادامه پیدا می‌کند.

import { after } from "next/server";
import { q, q1 } from "./db";
import { safeEqual } from "./auth";
import { chatIdleMinutes, finalizeCall, markCallEnded, runTurn, startCall, type TurnInput } from "./agent/run";
import { cleanSource } from "./labels";

/** کلیدهای مجاز از CHANNEL_API_KEY (چند کلید با فاصله یا ویرگول؛ هر کلید حداقل ۲۰ نویسه) */
function channelKeys(): string[] {
  return (process.env.CHANNEL_API_KEY ?? "")
    .split(/[\s,]+/)
    .map((k) => k.trim())
    .filter((k) => k.length >= 20);
}

export function channelApiEnabled(): boolean {
  return channelKeys().length > 0;
}

/** کلید از هدر Authorization: Bearer … یا X-Api-Key */
export function channelAuthorized(req: Request): boolean {
  const keys = channelKeys();
  if (!keys.length) return false;
  const auth = req.headers.get("authorization") ?? "";
  const given = (auth.match(/^Bearer\s+(.+)$/i)?.[1] ?? req.headers.get("x-api-key") ?? "").trim();
  if (!given) return false;
  let ok = false;
  for (const k of keys) ok = safeEqual(given, k) || ok; // همه بررسی می‌شوند تا زمان پاسخ چیزی لو ندهد
  return ok;
}

/** شناسه‌ی کاربر بیرونی: هر متنی تا ۱۰۰ نویسه، بدون نویسه‌ی کنترلی */
export function cleanExternalUser(raw: unknown): string | null {
  if (typeof raw !== "string" && typeof raw !== "number") return null;
  const s = String(raw).trim();
  return s && s.length <= 100 && !/[\u0000-\u001f\u007f]/.test(s) ? s : null;
}

// پیام‌های یک کاربر پشت سر هم پردازش می‌شوند (مثلاً «سلام» و «قیمت ۲۰۶؟» که با هم می‌رسند)
const g = globalThis as unknown as { channelQueues?: Map<string, Promise<unknown>> };
const queues = (g.channelQueues ??= new Map());

function serialize<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(key) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  queues.set(key, run);
  void run.catch(() => {}).finally(() => {
    if (queues.get(key) === run) queues.delete(key);
  });
  return run;
}

/** خلاصه‌سازی و اعلان n8n بعد از فرستادن پاسخ انجام می‌شود تا مشتری منتظر نماند */
function closeLater(callId: string) {
  after(() => finalizeCall(callId).catch((e) => console.error("finalize chat", e)));
}

type OpenConversation = { id: string; idle: boolean; state: Record<string, unknown> };

async function findOpen(source: string, user: string): Promise<OpenConversation | null> {
  return q1<OpenConversation>(
    `SELECT id, state, last_activity_at < now() - make_interval(mins => $3) AS idle
       FROM calls WHERE source = $1 AND external_user = $2 AND status = 'active'`,
    [source, user, chatIdleMinutes()],
  );
}

export type ChannelMessage = {
  source: string;
  user: string;
  text: string;
  /** نام نمایشی کاربر در پیام‌رسان (اختیاری) */
  name?: string | null;
  /** شماره‌ی موبایل اگر سرویس بیرونی آن را دارد (مثلاً اشتراک شماره در بله) */
  phone?: string | null;
  /** پیام صوتی: نتیجه‌ی موتورهای گفتار و خود صدا */
  input?: TurnInput;
};

export type ChannelReply = {
  conversationId: string;
  /** این پیام گفت‌وگوی تازه‌ای شروع کرد */
  started: boolean;
  /** خوشامد گفت‌وگوی تازه؛ لازم نیست جدا فرستاده شود چون پاسخ به پیام مشتری جواب می‌دهد */
  greeting: string | null;
  /** متن پیام مشتری بعد از اصلاح نام خودروها */
  userText: string;
  reply: string;
  /** دستیار خداحافظی کرد و گفت‌وگو بسته شد؛ پیام بعدی گفت‌وگوی تازه شروع می‌کند */
  ended: boolean;
};

/** پیام کاربر را به گفت‌وگوی باز او اضافه می‌کند (یا گفت‌وگوی تازه می‌سازد) و پاسخ دستیار را برمی‌گرداند */
export function handleChannelMessage(msg: ChannelMessage): Promise<ChannelReply> {
  const source = cleanSource(msg.source) ?? "api";
  const user = msg.user;
  return serialize(`${source}:${user}`, async () => {
    let open = await findOpen(source, user);
    if (open?.idle) {
      // گفت‌وگوی قبلی مدت‌ها پیش رها شده: بسته می‌شود (خلاصه و اعلان بعد از پاسخ) و گفت‌وگوی تازه شروع می‌شود
      if (await markCallEnded(open.id)) closeLater(open.id);
      open = null;
    }

    let started = false;
    let greeting: string | null = null;
    let id = open?.id ?? null;
    if (!id) {
      try {
        const s = await startCall({ channel: "chat", source, externalUser: user, callerNumber: msg.phone ?? null });
        id = s.callId;
        greeting = s.greeting;
        started = true;
      } catch (e) {
        // درخواست هم‌زمان از سرور دیگری همین گفت‌وگو را ساخت
        if ((e as { code?: string }).code !== "23505") throw e;
        id = (await findOpen(source, user))?.id ?? null;
        if (!id) throw e;
      }
    }

    const name = msg.name?.trim().slice(0, 60);
    if (name && (started || open?.state?.profile_name !== name)) {
      await q(`UPDATE calls SET state = state || jsonb_build_object('profile_name', $2::text) WHERE id = $1`, [id, name]);
    }

    const turn = await runTurn(id, msg.text, {}, msg.input ?? {});
    if (turn.endCall && (await markCallEnded(id))) closeLater(id);
    return { conversationId: id, started, greeting, userText: turn.userText, reply: turn.reply, ended: turn.endCall };
  });
}

/** بستن دستی گفت‌وگوی باز یک کاربر (مثلاً وقتی کاربر گفت‌وگو را در پیام‌رسان پاک کرد) */
export async function endChannelConversation(sourceRaw: string, user: string): Promise<boolean> {
  const source = cleanSource(sourceRaw) ?? "api";
  const open = await findOpen(source, user);
  if (!open || !(await markCallEnded(open.id))) return false;
  closeLater(open.id);
  return true;
}
