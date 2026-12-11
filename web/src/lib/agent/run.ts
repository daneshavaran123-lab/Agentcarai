// موتور مکالمه: شروع تماس، هر نوبت گفتگو، پایان تماس و خلاصه‌سازی

import { noteAiError } from "../ai-errors";
import { q, q1 } from "../db";
import { cleanForChat, cleanForSpeech, normalizePhone, toFaDigits } from "../persian";
import { jalaliDate, tehranParts } from "../calendar";
import { APPT_KIND, INTEREST, OUTCOME, type Channel } from "../labels";
import { getAgentSettings, getAvatar, getShop, renderGreeting } from "../settings";
import { getLlm } from "../ai-services";
import type { ChatMessage } from "../providers/llm";
import { notifyN8n } from "../n8n";
import { understandCarNames } from "../cars/names";
import { carNotes } from "../cars/vocab";
import { saveCallAudio, purgeOldAudio, type IncomingAudio } from "../call-audio";
import type { SttDetail } from "../stt-hybrid";
import { buildSystemPrompt, SUMMARY_PROMPT } from "./prompt";
import { beforeTurn } from "./confirm";
import { runTool, toolsFor, type ToolContext } from "./tools";
import { checkReply, correctionNote, loadGuardFacts, safeReply, type GuardIssue } from "./guard";
import { jsonObjectsIn, parseModelOutput } from "./json-mode";

const MAX_TOOL_STEPS = 4;
const HISTORY_LIMIT = 40;
const FORMAT_NOTE =
  '[بررسی خودکار، نه حرف مشتری] خروجی قبلی قابل خواندن نبود. فقط یک شیء JSON معتبر بنویس: {"type":"reply","text":"…","end_call":false} یا {"type":"tool","name":"…","args":{…}}';
const FALLBACK_REPLY = "ببخشید، یک لحظه مشکلی پیش اومد. میشه دوباره بفرمایید؟";

type CallRow = {
  id: string;
  channel: Channel;
  source: string | null;
  caller_number: string | null;
  customer_id: number | null;
  status: "active" | "ended";
  state: Record<string, unknown>;
};

type MessageRow = {
  id: number;
  role: "user" | "assistant" | "tool";
  content: string;
  tool_name: string | null;
  tool_args: Record<string, unknown> | null;
  tool_result: Record<string, unknown> | null;
};

export type Timings = { stt_ms?: number; llm_ms?: number; tts_ms?: number };

// ---------- شروع تماس ----------

export async function startCall(opts: {
  channel: Channel;
  callerNumber?: string | null;
  /** website / instagram / app / ... (پاک‌شده با cleanSource) */
  source?: string | null;
  /** شناسه‌ی مشتری در سرویس بیرونی برای ادامه‌ی گفت‌وگو (API پیام) */
  externalUser?: string | null;
}) {
  await closeStaleCalls();
  const callerNumber = normalizePhone(opts.callerNumber ?? null) ?? (opts.callerNumber?.trim() || null);
  const customer = callerNumber
    ? await q1<{ id: number }>("SELECT id FROM customers WHERE phone = $1", [callerNumber])
    : null;
  if (customer) await q("UPDATE customers SET last_contact_at = now() WHERE id = $1", [customer.id]);

  const call = await q1<{ id: string }>(
    "INSERT INTO calls (channel, caller_number, customer_id, source, external_user) VALUES ($1, $2, $3, $4, $5) RETURNING id",
    [opts.channel, callerNumber, customer?.id ?? null, opts.source ?? null, opts.externalUser ?? null],
  );
  if (!call) throw new Error("ایجاد تماس ناموفق بود");

  const [agent, shop, avatar] = await Promise.all([getAgentSettings(), getShop(), getAvatar()]);
  const greeting = renderGreeting(agent.greeting, shop, avatar);
  await q("INSERT INTO call_messages (call_id, role, content) VALUES ($1, 'assistant', $2)", [call.id, greeting]);
  return { callId: call.id, greeting };
}

// ---------- یک نوبت گفتگو ----------

function toolResultText(name: string, result: unknown, limit = 3500): string {
  let s = JSON.stringify(result);
  if (s.length > limit) s = s.slice(0, limit) + "…";
  return `[نتیجه‌ی ابزار ${name}]: ${s}`;
}

/** پیام‌های ذخیره‌شده را به فرمت مدل تبدیل می‌کند */
function historyToMessages(rows: MessageRow[], mode: "native" | "json"): ChatMessage[] {
  const out: ChatMessage[] = [];
  rows.forEach((r, idx) => {
    const isOld = idx < rows.length - 8;
    if (r.role === "user") out.push({ role: "user", content: r.content });
    else if (r.role === "assistant") {
      out.push({
        role: "assistant",
        content: mode === "json" ? JSON.stringify({ type: "reply", text: r.content, end_call: false }) : r.content,
      });
    } else if (r.role === "tool" && r.tool_name && r.tool_name !== "guard") {
      const args = r.tool_args ?? {};
      const result = r.tool_result ?? {};
      if (mode === "native") {
        const id = `call_${r.id}`;
        out.push({ role: "assistant", content: "", tool_calls: [{ id, name: r.tool_name, arguments: JSON.stringify(args) }] });
        out.push({ role: "tool", tool_call_id: id, name: r.tool_name, content: JSON.stringify(result).slice(0, isOld ? 1500 : 3500) });
      } else {
        out.push({ role: "assistant", content: JSON.stringify({ type: "tool", name: r.tool_name, args }) });
        out.push({ role: "user", content: toolResultText(r.tool_name, result, isOld ? 1500 : 3500) });
      }
    }
  });
  return out;
}

async function loadCallContext(call: CallRow) {
  let customerName: string | null = null;
  let previousCalls = 0;
  let previousSummary: string | null = null;
  if (call.customer_id) {
    const c = await q1<{ name: string | null }>("SELECT name FROM customers WHERE id = $1", [call.customer_id]);
    customerName = c?.name ?? null;
    const prev = await q<{ summary: string | null }>(
      `SELECT summary FROM calls WHERE customer_id = $1 AND id <> $2 ORDER BY started_at DESC`,
      [call.customer_id, call.id],
    );
    previousCalls = prev.length;
    previousSummary = prev.find((p) => p.summary)?.summary ?? null;
  }
  return { customerName, previousCalls, previousSummary };
}

export type TurnInput = {
  /** نتیجه‌ی موتورهای گفتار (اصلی/دوم) برای بازبینی و تشخیص ناهم‌نظری درباره‌ی نام خودرو */
  stt?: SttDetail | null;
  /** صدای مشتری (فقط اگر نگه‌داری صدا در پنل روشن باشد ذخیره می‌شود) */
  audio?: IncomingAudio | null;
};

export async function runTurn(
  callId: string,
  userText: string,
  timings: Timings = {},
  input: TurnInput = {},
): Promise<{ reply: string; endCall: boolean; userText: string }> {
  const call = await q1<CallRow>("SELECT * FROM calls WHERE id = $1", [callId]);
  if (!call) throw new Error("تماس پیدا نشد");
  if (call.status === "ended") return { reply: "", endCall: true, userText };

  // نام خودروها: «دویست و شیش» → «پژو ۲۰۶»؛ متن خام در ستون heard می‌ماند
  const understood = await understandCarNames(userText);
  const text = understood.text;
  const lastAssistant = await q1<{ content: string }>(
    "SELECT content FROM call_messages WHERE call_id = $1 AND role = 'assistant' ORDER BY id DESC LIMIT 1",
    [callId],
  );
  const audioId = await saveCallAudio(callId, input.audio).catch((e) => (console.error("save audio", e), null));
  await q(
    "INSERT INTO call_messages (call_id, role, content, heard, stt_ms, stt, audio_id) VALUES ($1, 'user', $2, $3, $4, $5, $6)",
    [callId, text, understood.changed ? userText : null, timings.stt_ms ?? null, input.stt ? JSON.stringify(input.stt) : null, audioId],
  );

  const llm = await getLlm();
  const mode = llm.toolMode;
  const ctx: ToolContext = { callId, channel: call.channel, callerNumber: call.caller_number, spoken: Boolean(input.stt) };

  // تأیید پیش از ثبت: اگر مشتری درخواستِ در انتظار را تأیید کرد، همان ثبت می‌شود
  const pre = await beforeTurn({
    callId,
    channel: call.channel,
    state: call.state ?? {},
    userText: text,
    understood,
    stt: input.stt,
    lastAssistant: lastAssistant?.content ?? null,
  });
  const confirmNotes = [...pre.notes];
  if (pre.execute) {
    const result = await runTool(pre.execute.tool, pre.execute.args, { ...ctx, confirmed: true });
    await saveToolMessage(callId, pre.execute.tool, pre.execute.args, { ...result, confirmed: true });
    if (result.ok === false || result.error) {
      confirmNotes[0] = `مشتری تأیید کرد ولی ثبت انجام نشد: ${String(result.error ?? "خطا")}. مشکل را ساده بگو و راه بعدی را پیشنهاد بده.`;
    }
  }
  // وضعیت تازه (تأییدها، نام‌های مبهم و ثبت‌های همین نوبت)
  const state = (await q1<{ state: Record<string, unknown> }>("SELECT state FROM calls WHERE id = $1", [callId]))?.state ?? {};

  const rows = (
    await q<MessageRow>(
      `SELECT id, role, content, tool_name, tool_args, tool_result FROM call_messages
        WHERE call_id = $1 ORDER BY id DESC LIMIT ${HISTORY_LIMIT}`,
      [callId],
    )
  ).reverse();

  const extra = await loadCallContext(call);
  const system = await buildSystemPrompt(mode, {
    channel: call.channel,
    source: call.source,
    callerNumber: call.caller_number,
    state,
    ...extra,
    carNotes: carNotes(understood),
    confirmNotes,
  });
  const messages: ChatMessage[] = [{ role: "system", content: system }, ...historyToMessages(rows, mode)];
  const tools = mode === "native" ? toolsFor("native").map(({ name, description, parameters }) => ({ name, description, parameters })) : undefined;

  const t0 = Date.now();
  /** یک پاسخ می‌سازد (با ابزارها)؛ پیام‌ها و ثبت ابزارها به همین تماس اضافه می‌شود */
  const generate = async (): Promise<{ reply: string; endCall: boolean }> => {
    let reply = "";
    let endCall = false;
    let formatRetried = false;
    for (let step = 0; step <= MAX_TOOL_STEPS && !reply; step++) {
      const res = await llm.chat({ messages, tools });

      if (mode === "native") {
        if (res.toolCalls.length && step < MAX_TOOL_STEPS) {
          messages.push({ role: "assistant", content: res.content, tool_calls: res.toolCalls });
          for (const tc of res.toolCalls) {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(tc.arguments || "{}");
            } catch {
              /* ورودی خراب */
            }
            const result = await runTool(tc.name, args, ctx);
            if (tc.name === "end_call") endCall = true;
            await saveToolMessage(callId, tc.name, args, result);
            messages.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: JSON.stringify(result) });
          }
          if (endCall && res.content.trim()) reply = res.content;
          continue;
        }
        reply = res.content;
        break;
      }

      const out = parseModelOutput(res.content);
      if (out.kind === "tool" && step < MAX_TOOL_STEPS) {
        const result = await runTool(out.name, out.args, ctx);
        await saveToolMessage(callId, out.name, out.args, result);
        messages.push({ role: "assistant", content: JSON.stringify({ type: "tool", name: out.name, args: out.args }) });
        messages.push({ role: "user", content: toolResultText(out.name, result) });
        continue;
      }
      if (out.kind === "reply") {
        reply = out.text;
        endCall = out.endCall;
      } else if (out.kind === "text") {
        reply = out.text; // مدل JSON نداد؛ خود متن را بگو
      } else if (out.kind === "invalid" && step < MAX_TOOL_STEPS && !formatRetried) {
        // JSON خراب یا خالی: یک بار دیگر با یادآوری قالب (به مشتری نشان داده نمی‌شود)
        formatRetried = true;
        messages.push({ role: "assistant", content: res.content.slice(0, 1500) });
        messages.push({ role: "user", content: FORMAT_NOTE });
        continue;
      }
      break;
    }
    return { reply, endCall };
  };

  let reply = "";
  let endCall = false;
  try {
    ({ reply, endCall } = await generate());
    // دقت: قیمت یا خودرویی که از ابزارها نیامده گفته نشود
    const issues = await checkReply(reply, await loadGuardFacts(callId));
    if (issues.length) {
      const first = reply;
      messages.push({ role: "assistant", content: mode === "json" ? JSON.stringify({ type: "reply", text: first, end_call: false }) : first });
      messages.push({ role: "user", content: correctionNote(issues) });
      ({ reply, endCall } = await generate());
      const again: GuardIssue[] = await checkReply(reply, await loadGuardFacts(callId));
      if (again.length) {
        reply = safeReply(Boolean(call.caller_number || state.customer_phone));
        endCall = false;
      }
      await saveToolMessage(callId, "guard", { reply: first }, { issues, fixed: again.length === 0, ...(again.length ? { second_issues: again } : {}) });
    }
  } catch (e) {
    console.error("LLM error", e);
    noteAiError("llm", e);
  }

  // «آقا»/«خانم» فقط وقتی که خود مشتری گفته باشد؛ مدل گاهی از روی اسم حدس می‌زند
  const saidTitle = rows.some((r) => r.role === "user" && /(آقا|خانم)/.test(r.content)) || /(آقا|خانم)/.test(text);
  if (!saidTitle) reply = dropGuessedTitle(reply);
  reply = (call.channel === "chat" ? cleanForChat(reply) : cleanForSpeech(reply)) || FALLBACK_REPLY;
  const llmMs = Date.now() - t0;
  timings.llm_ms = llmMs;
  await q("INSERT INTO call_messages (call_id, role, content, llm_ms) VALUES ($1, 'assistant', $2, $3)", [
    callId,
    reply,
    llmMs,
  ]);
  await q("UPDATE calls SET turns = turns + 1, last_activity_at = now() WHERE id = $1", [callId]);
  return { reply, endCall, userText: text };
}

async function saveToolMessage(callId: string, name: string, args: unknown, result: unknown) {
  await q(
    "INSERT INTO call_messages (call_id, role, content, tool_name, tool_args, tool_result) VALUES ($1, 'tool', '', $2, $3, $4)",
    [callId, name, JSON.stringify(args ?? {}), JSON.stringify(result ?? {})],
  );
}

/** زمان پاسخ صوتی را روی آخرین پیام دستیار ثبت می‌کند */
export async function recordTtsTiming(callId: string, ttsMs: number) {
  await q(
    `UPDATE call_messages SET tts_ms = $2 WHERE id = (
       SELECT id FROM call_messages WHERE call_id = $1 AND role = 'assistant' ORDER BY id DESC LIMIT 1)`,
    [callId, ttsMs],
  );
}

// ---------- پایان تماس ----------

async function decideOutcome(callId: string, userTurns: number): Promise<string> {
  const r = await q1<{ a: number; s: number; c: number; l: number }>(
    `SELECT (SELECT count(*)::int FROM appointments WHERE call_id = $1) AS a,
            (SELECT count(*)::int FROM sell_requests WHERE call_id = $1) AS s,
            (SELECT count(*)::int FROM callback_requests WHERE call_id = $1) AS c,
            (SELECT count(*)::int FROM car_requests WHERE call_id = $1) AS l`,
    [callId],
  );
  if (r?.a) return "appointment";
  if (r?.s) return "sell_request";
  if (r?.c) return "callback";
  if (r?.l) return "lead";
  return userTurns > 0 ? "info" : "no_interaction";
}

async function summarize(callId: string): Promise<{ summary: string | null; interest: string | null }> {
  const rows = await q<MessageRow>(
    "SELECT id, role, content, tool_name, tool_args, tool_result FROM call_messages WHERE call_id = $1 ORDER BY id",
    [callId],
  );
  const transcript = rows
    .map((r) => {
      if (r.role === "user") return `مشتری: ${r.content}`;
      if (r.role === "assistant") return `دستیار: ${r.content}`;
      if (r.tool_name === "suggest_cars" || r.tool_name === "compare_cars") {
        const res = r.tool_result as { suggestions?: { title?: string }[]; cars?: { title?: string }[] } | null;
        const titles = (res?.suggestions ?? res?.cars ?? []).map((c) => c.title).filter(Boolean);
        return titles.length ? `[${r.tool_name === "suggest_cars" ? "پیشنهاد" : "مقایسه"}: ${titles.join("، ")}]` : "";
      }
      if (r.tool_name && !["search_cars", "get_car_details", "guard"].includes(r.tool_name)) {
        return `[ثبت ${r.tool_name}: ${JSON.stringify(r.tool_args)}]`;
      }
      return "";
    })
    .filter(Boolean)
    .join("\n")
    .slice(-12000);
  try {
    const res = await (await getLlm()).chat({
      messages: [
        { role: "system", content: SUMMARY_PROMPT },
        { role: "user", content: transcript },
      ],
      maxTokens: 400,
      temperature: 0.2,
    });
    const clean = res.content.replace(/<think>[\s\S]*?<\/think>/gi, "");
    const parsed = jsonObjectsIn(clean.replace(/```(?:json|JSON)?/g, "")).find((o) => typeof o.summary === "string");
    const summary = typeof parsed?.summary === "string" ? parsed.summary : clean.trim().slice(0, 600) || null;
    const interest = ["hot", "warm", "cold"].includes(String(parsed?.interest_level)) ? String(parsed?.interest_level) : null;
    return { summary, interest };
  } catch (e) {
    console.error("summary failed", e);
    return { summary: null, interest: null };
  }
}

export async function endCall(callId: string): Promise<boolean> {
  if (!(await markCallEnded(callId))) return false;
  await finalizeCall(callId);
  return true;
}

/** فقط وضعیت را «پایان‌یافته» می‌کند (سریع)؛ false یعنی قبلاً بسته شده بود */
export async function markCallEnded(callId: string): Promise<boolean> {
  const ended = await q1<{ id: string }>(
    `UPDATE calls SET status = 'ended', ended_at = now(), avatar_session = NULL,
            duration_sec = GREATEST(0, EXTRACT(EPOCH FROM (now() - started_at))::int)
      WHERE id = $1 AND status = 'active' RETURNING id`,
    [callId],
  );
  return Boolean(ended);
}

/** نتیجه، خلاصه و اعلان n8n برای تماسی که تازه بسته شده (ممکن است چند ثانیه طول بکشد) */
export async function finalizeCall(callId: string): Promise<void> {
  const userTurns =
    (await q1<{ n: number }>("SELECT count(*)::int AS n FROM call_messages WHERE call_id = $1 AND role = 'user'", [callId]))
      ?.n ?? 0;
  const outcome = await decideOutcome(callId, userTurns);
  let summary: string | null = null;
  let interest: string | null = outcome === "appointment" ? "hot" : null;
  if (userTurns > 0) {
    const s = await summarize(callId);
    summary = s.summary;
    interest = interest ?? s.interest;
  }
  await q("UPDATE calls SET outcome = $2, summary = $3, interest_level = $4 WHERE id = $1", [
    callId,
    outcome,
    summary,
    interest,
  ]);

  if (userTurns > 0) await notifyCallEnded(callId);
}

/** اطلاعات کامل تماس را برای n8n می‌فرستد (پیامک تأیید وقت، اعلان به فروشنده و ...) */
async function notifyCallEnded(callId: string) {
  const call = await q1(
    `SELECT c.id, c.channel, c.source, c.caller_number, c.started_at, c.duration_sec, c.outcome, c.interest_level, c.summary,
            cu.name AS customer_name, cu.phone AS customer_phone
       FROM calls c LEFT JOIN customers cu ON cu.id = c.customer_id WHERE c.id = $1`,
    [callId],
  );
  const [appointments, callbacks, sellRequests, carRequests, shop] = await Promise.all([
    q(
      `SELECT a.id, a.kind, a.scheduled_at, cr.code AS car_code,
              cr.brand || ' ' || cr.model AS car_title
         FROM appointments a LEFT JOIN cars cr ON cr.id = a.car_id WHERE a.call_id = $1`,
      [callId],
    ),
    q("SELECT id, reason, priority, preferred_time FROM callback_requests WHERE call_id = $1", [callId]),
    q("SELECT * FROM sell_requests WHERE call_id = $1", [callId]),
    q("SELECT * FROM car_requests WHERE call_id = $1", [callId]),
    getShop(),
  ]);
  // متن آماده‌ی فارسی تا n8n نیازی به تبدیل تاریخ نداشته باشد
  const callRow = call as Record<string, unknown> | null;
  const callOut = callRow && {
    ...callRow,
    outcome_fa: OUTCOME[String(callRow.outcome)] ?? null,
    interest_fa: INTEREST[String(callRow.interest_level)] ?? null,
  };
  const appointmentsOut = (appointments as Record<string, unknown>[]).map((a) => {
    const at = new Date(a.scheduled_at as string);
    return {
      ...a,
      kind_fa: APPT_KIND[String(a.kind)] ?? String(a.kind),
      when_fa: `${jalaliDate(at, false)} ساعت ${toFaDigits(tehranParts(at).time)}`,
    };
  });
  await notifyN8n("call-ended", {
    call: callOut,
    appointments: appointmentsOut,
    callbacks,
    sellRequests,
    carRequests,
    shop: { name: shop.name, address: shop.address, phone: shop.phone, salesPhone: shop.salesPhone, managerPhone: shop.managerPhone },
  });
}

/** دقیقه‌های بی‌فعالیتی که بعدش گفت‌وگوی متنی بسته می‌شود (پیام بعدی گفت‌وگوی تازه می‌سازد) */
export function chatIdleMinutes(): number {
  const n = Number(process.env.CHAT_IDLE_MINUTES);
  return Number.isFinite(n) && n >= 5 && n <= 24 * 60 ? Math.round(n) : 30;
}

/**
 * تماس‌هایی که بی‌فعالیت مانده‌اند را می‌بندد (مثلاً وقتی کاربر صفحه را بسته):
 * تماس صوتی بعد از ۱۰ دقیقه، گفت‌وگوی متنی بعد از CHAT_IDLE_MINUTES (پیش‌فرض ۳۰ دقیقه)
 */
/** صدایی که فهمیده نشد: برای بازبینی ثبت می‌شود و در تاریخچه می‌ماند تا مدل بداند تکرار خواسته شد */
export async function recordUnheard(callId: string, reply: string, input: TurnInput = {}, sttMs?: number) {
  const call = await q1<{ status: string }>("SELECT status FROM calls WHERE id = $1", [callId]);
  if (!call || call.status !== "active") return;
  const audioId = await saveCallAudio(callId, input.audio).catch(() => null);
  if (!audioId && !input.stt) return;
  await q(
    "INSERT INTO call_messages (call_id, role, content, stt_ms, stt, audio_id) VALUES ($1, 'user', '(نامفهوم)', $2, $3, $4)",
    [callId, sttMs ?? null, input.stt ? JSON.stringify(input.stt) : null, audioId],
  );
  await q("INSERT INTO call_messages (call_id, role, content) VALUES ($1, 'assistant', $2)", [callId, reply]);
  await q("UPDATE calls SET last_activity_at = now() WHERE id = $1", [callId]);
}

export async function closeStaleCalls() {
  await purgeOldAudio().catch((e) => console.error("purge audio", e));
  const stale = await q<{ id: string }>(
    `SELECT id FROM calls
      WHERE status = 'active'
        AND last_activity_at < now() - CASE WHEN channel = 'chat' THEN make_interval(mins => $1) ELSE interval '10 minutes' END
      LIMIT 20`,
    [chatIdleMinutes()],
  );
  for (const s of stale) {
    await endCall(s.id).catch((e) => console.error("closeStaleCalls", e));
  }
}

/** «خانم احمدی عزیز» ← «احمدی عزیز»: عنوانی که مشتری خودش نگفته حذف می‌شود */
export function dropGuessedTitle(reply: string): string {
  return reply.replace(/(^|[\s،,.!؟?«(])(?:آقای|آقا|خانم)\s+(?=[\u0600-\u06FF])/g, "$1");
}
